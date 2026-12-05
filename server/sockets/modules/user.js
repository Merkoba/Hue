module.exports = (App) => {
  // Changes usernames
  App.handler.public.change_username = async (socket, data) => {
    if (typeof data.username !== `string`) {
      return
    }

    if (data.username.length === 0) {
      return
    }

    if (data.username.length > App.config.max_username_length) {
      return
    }

    if (App.utilz.clean_username(data.username) !== data.username) {
      return
    }

    let old_username = socket.hue.username

    if (old_username === data.username) {
      return
    }

    // Superuser rights come from the username, so they can't be taken by renaming
    // Superusers themselves can still change the case of their own name
    if (App.handler.is_superuser_name(data.username) && !socket.hue.superuser) {
      App.handler.user_emit(socket, `username_already_exists`, {username: data.username})
      return
    }

    let ans = await App.db_manager.change_username(socket.hue.user_id, old_username, data.username)

    if (!ans) {
      App.handler.user_emit(socket, `username_already_exists`, {
        username: data.username,
      })

      return
    }

    await App.handler.modify_socket_properties(
      socket.hue.user_id,
      {username: data.username},
      {
        method: `new_username`,
        data: {
          user_id: socket.hue.user_id,
          username: data.username,
          old_username,
        },
      },
    )
  }

  // Changes passwords
  App.handler.public.change_password = async (socket, data) => {
    if (typeof data.password !== `string`) {
      return
    }

    if (
      (data.password.length === 0) ||
      (data.password.length < App.config.min_password_length)
    ) {
      return
    }

    if (data.password.length > App.config.max_password_length) {
      return
    }

    try {
      await App.db_manager.change_user_password(socket.hue.user_id, data.password)
      App.handler.user_emit(socket, `password_changed`, {})

      // Close the user's other connections (e.g. a session someone else might be using)
      let sockets = await App.handler.get_all_sockets()

      for (let socc of sockets) {
        if (socc && socc.hue && (socc.id !== socket.id) && (socc.hue.user_id === socket.hue.user_id)) {
          socc.disconnect()
        }
      }
    }
    catch (err) {
      App.logger.log_error(err)
    }
  }

  // Handles bio changes
  App.handler.public.change_bio = async (socket, data) => {
    if (typeof data.bio !== `string`) {
      return
    }

    if (data.bio.length > App.config.max_bio_length) {
      return
    }

    if (data.bio.split(`\n`).length > App.config.max_bio_lines) {
      return
    }

    if (data.bio !== App.utilz.single_linebreak(data.bio)) {
      return
    }

    if (socket.hue.bio === data.bio) {
      return
    }

    await App.handler.modify_socket_properties(socket.hue.user_id, {bio: data.bio})

    let userinfo = await App.db_manager.get_user([`id`, socket.hue.user_id])

    if (!userinfo) {
      return
    }

    userinfo.bio = socket.hue.bio

    App.handler.room_emit(socket, `bio_changed`, {
      user_id: socket.hue.user_id,
      username: socket.hue.username,
      bio: socket.hue.bio,
    })
  }

  // Handles uploaded profile images
  App.handler.upload_profilepic = async (socket, data) => {
    if (data.image_file === undefined) {
      return
    }

    let dimensions = App.i.image_dimensions(data.image_file)

    if (
      (dimensions.width !== App.config.profilepic_diameter) ||
      (dimensions.height !== App.config.profilepic_diameter)
    ) {
      App.handler.user_emit(socket, `upload_error`, {})
      return
    }

    let size = data.image_file.byteLength / 1024

    if ((size === 0) || (size > App.config.max_profilepic_size)) {
      App.handler.user_emit(socket, `upload_error`, {})
      return
    }

    let file_name = `profilepic.png`
    let user_id = socket.hue.user_id

    // Superusers can change other users' profile pictures
    if (data.user_id && (data.user_id !== socket.hue.user_id)) {
      if (!socket.hue.superuser || !App.db_manager.valid_id(data.user_id)) {
        return
      }

      if (!await App.db_manager.get_user([`id`, data.user_id])) {
        return
      }

      user_id = data.user_id
    }

    let container = App.i.path.join(App.vars.media_root, `user`, user_id)

    if (!App.i.fs.existsSync(container)) {
      App.i.fs.mkdirSync(container, {recursive: true})
    }

    let path = App.i.path.join(container, file_name)

    try {
      await App.i.fsp.writeFile(path, data.image_file)
      await App.strip_metadata(path)
      await App.handler.do_change_profilepic(socket, user_id)
    }
    catch (err) {
      App.logger.log_error(err)
      App.handler.user_emit(socket, `upload_error`, {})
    }
  }

  // Completes profile image changes
  App.handler.do_change_profilepic = async (socket, user_id) => {
    let userinfo = await App.db_manager.get_user([`id`, user_id])

    if (!userinfo) {
      return
    }

    // Use the target user's version (it might not be the uploader)
    let new_ver = (userinfo.profilepic_version || 0) + 1
    userinfo.profilepic_version = new_ver

    await App.handler.modify_socket_properties(
      user_id,
      {profilepic_version: new_ver},
      {
        method: `profilepic_changed`,
        data: {
          user_id,
          profilepic_version: new_ver,
          username: ``,
        },
      },
    )
  }

  // Handles uploaded audio clips
  App.handler.upload_audioclip = async (socket, data) => {
    if (data.audio_file === undefined) {
      return
    }

    let size = data.audio_file.byteLength / 1024

    if ((size === 0) || (size > App.config.max_audioclip_size)) {
      App.handler.user_emit(socket, `upload_error`, {})
      return
    }

    let file_name = `audioclip.mp3`
    let container = App.i.path.join(App.vars.media_root, `user`, socket.hue.user_id)

    if (!App.i.fs.existsSync(container)) {
      App.i.fs.mkdirSync(container, {recursive: true})
    }

    let path = App.i.path.join(container, file_name)

    try {
      await App.i.fsp.writeFile(path, data.audio_file)
      await App.strip_metadata(path)
      await App.handler.do_change_audioclip(socket, file_name)
    }
    catch (err) {
      App.logger.log_error(err)
      App.handler.user_emit(socket, `upload_error`, {})
    }
  }

  // Remove the audio clip
  App.handler.public.remove_audioclip = (socket, data) => {
    let file_name = `audioclip.mp3`
    let container = App.i.path.join(App.vars.media_root, `user`, socket.hue.user_id)
    let path = App.i.path.join(container, file_name)

    if (App.i.fs.existsSync(path)) {
      App.i.fs.unlink(path, (err) => {
        if (err) {
          App.logger.log_error(err)
        }
      })
    }
  }

  // Completes audio clip changes
  App.handler.do_change_audioclip = async (socket, file_name) => {
    let new_ver = (socket.hue.audioclip_version || 0) + 1
    let userinfo = await App.db_manager.get_user([`id`, socket.hue.user_id])
    userinfo.audioclip_version = new_ver

    await App.handler.modify_socket_properties(
      socket.hue.user_id,
      {audioclip_version: new_ver},
      {
        method: `audioclip_changed`,
        data: {
          user_id: socket.hue.user_id,
          username: socket.hue.username,
          audioclip_version: new_ver,
        },
      },
    )
  }
}