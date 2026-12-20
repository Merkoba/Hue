module.exports = (App) => {
  // Receives sliced files uploads and requests more slices
  // Sends uploaded files to respective functions
  App.handler.public.slice_upload = async (socket, data) => {
    if (!App.handler.check_limited(socket)) {
      App.handler.add_spam(socket, App.vars.limited_spam)
      return
    }

    if (!data || !data.data || (data.data.length > App.config.upload_slice_size)) {
      App.handler.add_spam(socket)
      return
    }

    if (!data.name || !data.action || !data.date) {
      App.handler.add_spam(socket)
      return
    }

    if ((typeof data.name !== `string`) || (typeof data.action !== `string`)) {
      App.handler.add_spam(socket)
      return
    }

    if ((typeof data.date !== `number`) && (typeof data.date !== `string`)) {
      App.handler.add_spam(socket)
      return
    }

    if (String(data.date).length > 30) {
      App.handler.add_spam(socket)
      return
    }

    let key = `${socket.hue.user_id}_${data.date}`

    // Tell the client the upload was rejected so it doesn't wait forever
    let fail = () => {
      delete App.vars.files[key]
      App.handler.user_emit(socket, `upload_error`, {date: data.date})
    }

    let file = App.vars.files[key]

    if (!file) {
      let spam_ans = App.handler.add_spam(socket)

      if (!spam_ans) {
        return
      }

      // Limit simultaneous uploads per user (each one is buffered in memory)
      let prefix = `${socket.hue.user_id}_`
      // Cancelled uploads stay in the list until the cleanup loop, they don't count
      let active = Object.keys(App.vars.files)
        .filter(k => k.startsWith(prefix) && !App.vars.files[k].cancelled).length

      if (active >= (App.sconfig.max_concurrent_uploads || 3)) {
        return fail()
      }

      // Max size in KB for each kind of upload
      let max_sizes = {
        image_upload: App.config.max_image_size,
        background_upload: App.config.max_image_size,
        profilepic_upload: App.config.max_profilepic_size,
        audioclip_upload: App.config.max_audioclip_size,
        tv_upload: App.config.max_tv_size,
      }

      // Own properties only, names like 'constructor' would skip the size limits
      if (!Object.prototype.hasOwnProperty.call(max_sizes, data.action)) {
        return fail()
      }

      if ((typeof data.size !== `number`) || !Number.isFinite(data.size) || !(data.size > 0) ||
        ((data.size / 1024) > max_sizes[data.action])) {
        return fail()
      }

      if (data.action === `background_upload`) {
        if (!App.handler.is_admin_or_op(socket)) {
          return fail()
        }
      }

      if (data.action === `profilepic_upload`) {
        // Only superusers can change another user's profile picture
        if ((data.user_id !== undefined) && (data.user_id !== socket.hue.user_id)) {
          if (!socket.hue.superuser) {
            return fail()
          }

          if ((typeof data.user_id !== `string`) || !App.db_manager.valid_id(data.user_id)) {
            return fail()
          }
        }
      }

      let ext = data.name.split(`.`).pop().toLowerCase()

      if ((data.action === `image_upload`) || (data.action === `background_upload`)) {
        if (!App.utilz.is_image(data.name)) {
          return fail()
        }
      }
      else if (data.action === `profilepic_upload`) {
        if (ext !== `png`) {
          return fail()
        }
      }
      else if (data.action === `tv_upload`) {
        if (!App.utilz.is_video(data.name) && !App.utilz.is_audio(data.name)) {
          return fail()
        }
      }
      else if (data.action === `audioclip_upload`) {
        if (ext !== `mp3`) {
          return fail()
        }
      }

      if (!/^\w+$/.test(ext)) {
        return fail()
      }

      if (data.name.length > App.config.safe_limit_4) {
        return fail()
      }

      if (data.comment !== undefined) {
        if (typeof data.comment !== `string`) {
          return fail()
        }

        if (data.comment.length > App.config.max_media_comment_length) {
          return fail()
        }
      }

      // Only copy known fields, the rest of the payload is ignored
      App.vars.files[key] = {
        ...App.vars.files_struct,
        action: data.action,
        name: data.name,
        size: data.size,
        date: data.date,
        comment: data.comment || ``,
        user_id: data.action === `profilepic_upload` ? data.user_id : undefined,
        extension: ext,
        max_size: max_sizes[data.action],
        data: [],
        spam_charge: 0,
        spam_total: 0,
        updated: Date.now(),
      }

      file = App.vars.files[key]
    }

    if (file.cancelled) {
      delete App.vars.files[key]
      return
    }

    if (!Buffer.isBuffer(data.data) && !(data.data instanceof ArrayBuffer) &&
      !ArrayBuffer.isView(data.data)) {
      delete App.vars.files[key]
      App.handler.add_spam(socket)
      return fail()
    }

    let buffer = Buffer.from(data.data)
    file.data.push(buffer)
    file.slice++
    file.received += buffer.length
    file.spam_charge += buffer.length
    let fsize = file.received / 1024

    if (fsize > file.max_size) {
      delete App.vars.files[key]
      return fail()
    }

    if (file.spam_charge > App.sconfig.upload_spam_charge) {
      let rounds = parseInt(file.spam_charge / App.sconfig.upload_spam_charge)

      // A single file can't use more than a third of the spam limit
      // Otherwise a big file on a fast connection gets the user banned
      let max_spam = Math.floor(App.sconfig.anti_spam_max_limit / 3)
      rounds = Math.min(rounds, max_spam - file.spam_total)

      if (rounds > 0) {
        file.spam_total += rounds
        let spam_ans = App.handler.add_spam(socket, rounds)

        if (!spam_ans) {
          return
        }
      }

      file.spam_charge = 0
    }

    file.updated = Date.now()

    if (file.slice * App.config.upload_slice_size >= file.size) {
      // Remove it now, slices arriving while the file is processed must not complete it again
      delete App.vars.files[key]
      App.handler.user_emit(socket, `upload_ended`, {date: data.date})
      let full_file = Buffer.concat(file.data)

      try {
        // Always use the action validated on the first slice
        if ((file.action === `image_upload`) || (file.action === `tv_upload`)) {
          let type = file.action === `image_upload` ? `image` : `tv`

          // Same lock and cooldown as changes by link, uploads must not bypass them
          await App.handler.with_media_lock(socket, type, async () => {
            let media_info = await App.handler.get_last_media(socket.hue.room_id, type)

            if (media_info && (Date.now() - media_info.date < App.sconfig[`${type}_change_cooldown`])) {
              App.handler.user_emit(socket, `${type}_cooldown_wait`, {})
              return
            }

            await App.handler.upload_media(socket, {
              file: full_file,
              file_name: file.name,
              extension: file.extension,
              comment: file.comment,
            }, type)
          })
        }
        else if (file.action === `profilepic_upload`) {
          await App.handler.upload_profilepic(socket, {
            image_file: full_file,
            user_id: file.user_id,
          })
        }
        else if (file.action === `background_upload`) {
          await App.handler.upload_background(socket, {
            image_file: full_file,
            extension: file.extension,
          })
        }
        else if (file.action === `audioclip_upload`) {
          await App.handler.upload_audioclip(socket, {
            audio_file: full_file,
            extension: file.extension,
          })
        }
      }
      catch (err) {
        App.logger.log_error(err)
        return fail()
      }
    }
    else {
      App.handler.user_emit(socket, `request_slice_upload`, {
        current_slice: file.slice,
        date: data.date,
      })
    }
  }

  // Flags a file as cancelled
  App.handler.public.cancel_upload = (socket, data) => {
    if ((typeof data.date !== `number`) && (typeof data.date !== `string`)) {
      return
    }

    let key = `${socket.hue.user_id}_${data.date}`
    let file = App.vars.files[key]

    if (file) {
      file.cancelled = true
    }
  }

  // Download media
  App.handler.download_media = async (socket, args = {}) => {
    let max_size = 1024 * 1024 * args.max_size

    // Without a timeout a slow server would keep the room's media change lock forever
    let timeout = App.sconfig.media_download_timeout || 60000

    // Check the size first when the server supports HEAD
    // Many servers don't (405), the GET below enforces the size limit anyway
    try {
      let head_res = await App.vars.fetch(args.src, {
        method: `HEAD`,
        timeout: App.sconfig.link_fetch_timeout || 10000,
      })

      if (head_res.ok) {
        let content_length = head_res.headers.get(`Content-Length`)

        if (content_length && (parseInt(content_length) > max_size)) {
          App.logger.log_error(`Media is too large: ${content_length} bytes`)
          return
        }
      }
    }
    catch (err) {
      // Blocked addresses must not be retried with GET
      if (err.message && err.message.includes(`Blocked`)) {
        throw err
      }
    }

    // 'size' makes node-fetch abort if the body exceeds the limit
    // 'timeout' covers the whole download (node-fetch v2)
    let res = await App.vars.fetch(args.src, {
      method: `GET`,
      size: max_size,
      timeout,
    })

    if (!res.ok) {
      App.logger.log_error(`Failed to fetch media: ${res.statusText}`)
      return
    }

    return await res.buffer()
  }

  // Remove all metadata from a file while preserving orientation
  App.strip_metadata = async (path) => {
    try {
      let tags = await App.i.exiftool.read(path)
      let write_tags = {
        all: null,
      }

      if (tags && tags.Orientation) {
        let orientation = tags.Orientation

        if (typeof orientation === `string`) {
          let orientation_map = {
            [`Horizontal (normal)`]: 1,
            [`Mirror horizontal`]: 2,
            [`Rotate 180`]: 3,
            [`Mirror vertical`]: 4,
            [`Mirror horizontal and rotate 270 CW`]: 5,
            [`Rotate 90 CW`]: 6,
            [`Mirror horizontal and rotate 90 CW`]: 7,
            [`Rotate 270 CW`]: 8,
          }

          orientation = orientation_map[orientation] || parseInt(orientation, 10)
        }

        if ((typeof orientation === `number`) && (orientation >= 1) && (orientation <= 8)) {
          write_tags[`Orientation#`] = orientation
        }
      }

      if (tags && tags.Rotation) {
        let rotation = parseInt(tags.Rotation, 10)

        if (!isNaN(rotation) && (rotation !== 0)) {
          write_tags.Rotation = rotation
        }
      }

      return await App.i.exiftool.write(path, write_tags, {
        writeArgs: [`-overwrite_original`],
      })
    }
    catch (err) {
      App.logger.log_error(`Metadata stripping failed.`)
      return path
    }
  }
}