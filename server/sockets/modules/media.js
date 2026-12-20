module.exports = (App) => {
  // Get a file name using the date and random numbers
  App.handler.generate_media_file_name = (extension) => {
    return `${Date.now()}_${App.utilz.random_sequence(3)}.${extension}`
  }

  // Handles sliced media uploads
  App.handler.upload_media = async (socket, data, type) => {
    if (data.file === undefined) {
      return
    }

    if (data.extension === undefined) {
      return
    }

    let size = data.file.byteLength / 1024

    if ((size === 0) || (size > App.config[`max_${type}_size`])) {
      App.handler.user_emit(socket, `upload_error`, {})
      return
    }

    if ((type === `image`) && !App.handler.is_valid_image(data.file, data.extension)) {
      App.handler.user_emit(socket, `upload_error`, {})
      return
    }

    if ((type === `tv`) && !App.handler.is_valid_tv(data.file)) {
      App.handler.user_emit(socket, `upload_error`, {})
      return
    }

    let file_name = App.handler.generate_media_file_name(data.extension)
    let container = App.i.path.join(App.vars.media_root, `room`, socket.hue.room_id, type)

    if (!App.i.fs.existsSync(container)) {
      App.i.fs.mkdirSync(container, {recursive: true})
    }

    let path = App.i.path.join(container, file_name)

    try {
      await App.i.fsp.writeFile(path, data.file)
      await App.strip_metadata(path)

      let obj = {}

      obj.src = file_name
      obj.username = socket.hue.username
      obj.size = size
      obj.type = `upload`
      obj.comment = data.comment
      obj.file_name = data.file_name

      await App.handler.do_change_media(socket, obj, type)
    }
    catch (err) {
      App.logger.log_error(err)
      App.handler.user_emit(socket, `upload_error`, {})
    }
  }

  // Check that a buffer really contains an image (names/extensions come from the client)
  // Only the supported formats are accepted, the library also detects others (svg, ico, etc)
  App.handler.is_valid_image = (buffer, extension) => {
    // heic isn't supported by the image-size library, check its file signature instead
    if (extension === `heic`) {
      if (!Buffer.isBuffer(buffer) || (buffer.length < 12)) {
        return false
      }

      let brands = [`heic`, `heix`, `hevc`, `hevx`, `heim`, `heis`, `mif1`, `msf1`]
      return (buffer.toString(`latin1`, 4, 8) === `ftyp`) && brands.includes(buffer.toString(`latin1`, 8, 12))
    }

    try {
      let dims = App.i.image_dimensions(buffer)

      if (!dims || !dims.width || !dims.height) {
        return false
      }

      return [`jpg`, `png`, `gif`, `webp`, `bmp`].includes(dims.type)
    }
    catch (err) {
      return false
    }
  }

  // Check that a buffer really contains video or audio (names/extensions come from the client)
  // It looks for the file signatures of the supported formats (mp4, m4a, webm, ogg, wav, flac, mp3)
  App.handler.is_valid_tv = (buffer) => {
    if (!Buffer.isBuffer(buffer) || (buffer.length < 12)) {
      return false
    }

    let s = (start, end) => buffer.toString(`latin1`, start, end)

    // mp4, m4a (some files start with other boxes instead of ftyp)
    if ([`ftyp`, `moov`, `mdat`, `free`, `skip`, `wide`].includes(s(4, 8))) {
      return true
    }

    // webm (EBML header)
    if (buffer.readUInt32BE(0) === 0x1A45DFA3) {
      return true
    }

    // ogg, flac
    if ([`OggS`, `fLaC`].includes(s(0, 4))) {
      return true
    }

    // wav
    if ((s(0, 4) === `RIFF`) && (s(8, 12) === `WAVE`)) {
      return true
    }

    // mp3 (and flac) with an ID3 tag
    if (s(0, 3) === `ID3`) {
      return true
    }

    // mp3 without a tag, look for an audio frame near the start (there can be padding)
    let limit = Math.min(buffer.length - 1, 4096)

    for (let i = 0; i < limit; i++) {
      if ((buffer[i] === 0xFF) && ((buffer[i + 1] & 0xE0) === 0xE0) && (buffer[i + 1] !== 0xFF)) {
        return true
      }
    }

    return false
  }

  // Delete the uploaded files of log messages that were removed
  // Otherwise the files would stay publicly reachable after the message is deleted
  App.handler.delete_log_media_files = (room_id, messages) => {
    for (let message of messages) {
      try {
        if (!message || !message.data || !App.vars.media_types.includes(message.type)) {
          continue
        }

        if (message.data.type !== `upload`) {
          continue
        }

        let source = message.data.source

        // Uploads are stored by file name only
        if ((typeof source !== `string`) || !/^[\w.-]+$/.test(source) || source.startsWith(`.`)) {
          continue
        }

        let path = App.i.path.join(App.vars.media_root, `room`, room_id, message.type, source)

        App.i.fs.unlink(path, (err) => {
          // The file might have been rotated out already
          if (err && (err.code !== `ENOENT`)) {
            App.logger.log_error(err)
          }
        })
      }
      catch (err) {
        App.logger.log_error(err)
      }
    }
  }

  // Media changes in progress, by room and type
  let media_locks = new Set()

  // Run a media change while holding a per room lock
  // Changes requested while another one is in progress get the cooldown message
  App.handler.with_media_lock = async (socket, type, func) => {
    let key = `${socket.hue.room_id}_${type}`

    if (media_locks.has(key)) {
      App.handler.user_emit(socket, `${type}_cooldown_wait`, {})
      return
    }

    media_locks.add(key)

    try {
      await func()
    }
    finally {
      media_locks.delete(key)
    }
  }

  // Completes media source changes
  App.handler.do_change_media = async (socket, data, type) => {
    let room_id, user_id

    if (typeof socket === `object`) {
      room_id = socket.hue.room_id
      user_id = socket.hue.user_id
    }
    else {
      room_id = socket
      user_id = `none`
    }

    let id = App.handler.generate_message_id()
    let date = Date.now()
    let comment = data.comment || data.file_name || ``
    let size = data.size || 0
    let title = ``
    let likes = []

    if (data.title) {
      title = App.i.he.decode(data.title)
    }

    if (data.query === undefined) {
      data.query = ``
    }

    if (!data.username) {
      user_id = ``
    }

    App.handler.room_emit(room_id, `${type}_source_changed`, {
      id,
      user_id,
      source: data.src,
      username: data.username,
      title,
      size,
      date,
      type: data.type,
      query: data.query,
      comment,
      likes,
    })

    let message = {
      type,
      data: {
        id,
        date,
        user_id,
        source: data.src,
        username: data.username,
        title,
        size,
        type: data.type,
        query: data.query,
        comment,
        likes,
      },
    }

    App.db_manager.push_item(`rooms`, room_id, `log_messages`, message)

    // Remove left over files
    if (data.type === `upload`) {
      let container = App.i.path.join(App.vars.media_root, `room`, room_id, type)

      if (!App.i.fs.existsSync(container)) {
        return
      }

      try {
        let files = await App.i.fsp.readdir(container)

        files.sort().reverse()

        for (let file of files.slice(App.sconfig[`max_stored_${type}`])) {
          let path = App.i.path.join(container, file)

          App.i.fs.unlink(path, (err) => {
            if (err) {
              App.logger.log_error(err)
            }
          })
        }
      }
      catch (err) {
        App.logger.log_error(err)
      }
    }
  }

  // Edit the comment of a media change
  App.handler.public.edit_media_comment = async (socket, data) => {
    if (!App.vars.media_types.includes(data.type)) {
      return
    }

    if ((typeof data.id !== `string`) || !data.id) {
      return
    }

    if (typeof data.comment !== `string`) {
      return
    }

    if (data.comment.length > App.config.max_media_comment_length) {
      return
    }

    let edited = false
    let info = await App.db_manager.get_room([`id`, socket.hue.room_id])

    if (!info) {
      return
    }

    for (let i = 0; i < info.log_messages.length; i++) {
      let message = info.log_messages[i]

      if (message.type !== data.type) {
        continue
      }

      if (message.data.id === data.id) {
        if (message.data.user_id === socket.hue.user_id) {
          message.data.comment = data.comment
          edited = true
          break
        }
        else {
          return
        }
      }
    }

    if (edited) {
      info.modified = Date.now()

      App.handler.room_emit(socket, `edited_media_comment`, {
        type: data.type,
        id: data.id,
        comment: data.comment,
      })
    }
  }

  // Delete all media files of a certain type from a room
  App.handler.delete_media_files = async (room_id, type) => {
    let container = App.i.path.join(App.vars.media_root, `room`, room_id, type)

    if (!App.i.fs.existsSync(container)) {
      return
    }

    try {
      let files = await App.i.fsp.readdir(container)

      for (let file of files) {
        let path = App.i.path.join(container, file)

        App.i.fs.unlink(path, (err) => {
          if (err) {
            App.logger.log_error(err)
          }
        })
      }
    }
    catch (err) {
      App.logger.log_error(err)
    }
  }

  // Get the last media object from the message log
  App.handler.get_last_media = async (room_id, type) => {
    let info = await App.db_manager.get_room([`id`, room_id])

    if (!info) {
      return
    }

    for (let item of info.log_messages.slice(0).reverse()) {
      if (item.type === type) {
        return item.data
      }
    }
  }
}