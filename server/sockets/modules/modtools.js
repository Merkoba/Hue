module.exports = (App) => {
  // Get ip address
  // X-Forwarded-For is only trusted when the connection comes from a proxy on a
  // loopback/private address (same machine, docker, LAN), and only its last entry
  // (added by that proxy) is used, the rest is client-controlled
  App.handler.get_ip_address = (socket) => {
    let remote = socket.client.conn.remoteAddress || ``
    let xff = socket.client.request.headers[`x-forwarded-for`]
    let trusted = remote && App.vars.is_private_ip(remote)

    if (trusted && (typeof xff === `string`) && xff.trim()) {
      return xff.split(`,`).pop().trim()
    }

    return remote
  }

  // Write banlist file
  App.handler.write_banlist_file = async () => {
    await App.i.fsp.writeFile(App.banlist_path, JSON.stringify(App.banlist))
  }

  // Check if user is banned
  App.handler.user_is_banned = (socket) => {
    if (socket.hue.username) {
      let username = socket.hue.username.toLowerCase()

      if (App.banlist.usernames.some(x => x.toLowerCase() === username)) {
        return true
      }
    }

    if (socket.hue.user_id && App.banlist.user_ids.includes(socket.hue.user_id)) {
      return true
    }

    if (socket.hue.ip_address && App.banlist.ip_addresses.includes(socket.hue.ip_address)) {
      return true
    }

    return false
  }

  // Disconnect a globally banned user and send them to a message page
  // so the client stops trying to reconnect
  App.handler.get_out_banned = (socket) => {
    let m = encodeURIComponent(`You are banned`)
    App.handler.user_emit(socket, `redirect`, {location: `/message?message=${m}`})
    App.handler.get_out(socket)
  }

  // Disconnect the connected sockets that match the global banlist
  // Without this a new ban only applies the next time the user connects
  App.handler.disconnect_banned_sockets = async () => {
    try {
      for (let socc of await App.handler.get_all_sockets()) {
        if (!socc || !socc.hue || socc.hue.superuser) {
          continue
        }

        if (App.handler.user_is_banned(socc)) {
          App.handler.get_out_banned(socc)
        }
      }
    }
    catch (err) {
      App.logger.log_error(err)
    }
  }

  // Bans a username globally
  App.handler.public.ban_username = async (socket, data) => {
    if (!socket.hue.superuser) {
      App.handler.anti_spam_ban(socket)
      return
    }

    if ((typeof data.username !== `string`) || (data.username.length === 0)) {
      return
    }

    let username = data.username.toLowerCase()

    if (App.banlist.usernames.some(x => x.toLowerCase() === username)) {
      App.handler.user_emit(socket, `item_already_included`, {})
      return
    }

    App.banlist.usernames.push(username)
    await App.handler.write_banlist_file()
    await App.handler.disconnect_banned_sockets()
    App.handler.user_emit(socket, `item_included`, {})
  }

  // Unbans a username globally
  App.handler.public.unban_username = async (socket, data) => {
    if (!socket.hue.superuser) {
      App.handler.anti_spam_ban(socket)
      return
    }

    if ((typeof data.username !== `string`) || (data.username.length === 0)) {
      return
    }

    let username = data.username.toLowerCase()

    if (!App.banlist.usernames.some(x => x.toLowerCase() === username)) {
      App.handler.user_emit(socket, `item_not_included`, {})
      return
    }

    for (let i = 0; i < App.banlist.usernames.length; i++) {
      if (App.banlist.usernames[i].toLowerCase() === username) {
        App.banlist.usernames.splice(i, 1)
        break
      }
    }

    await App.handler.write_banlist_file()
    App.handler.user_emit(socket, `item_removed`, {})
  }

  // Bans a user_id globally
  App.handler.public.ban_user_id = async (socket, data) => {
    if (!socket.hue.superuser) {
      App.handler.anti_spam_ban(socket)
      return
    }

    if ((typeof data.user_id !== `string`) || (data.user_id.length === 0)) {
      return
    }

    if (App.banlist.user_ids.includes(data.user_id)) {
      App.handler.user_emit(socket, `item_already_included`, {})
      return
    }

    App.banlist.user_ids.push(data.user_id)
    await App.handler.write_banlist_file()
    await App.handler.disconnect_banned_sockets()
    App.handler.user_emit(socket, `item_included`, {})
  }

  // Unbans a user_id globally
  App.handler.public.unban_user_id = async (socket, data) => {
    if (!socket.hue.superuser) {
      App.handler.anti_spam_ban(socket)
      return
    }

    if ((typeof data.user_id !== `string`) || (data.user_id.length === 0)) {
      return
    }

    if (!App.banlist.user_ids.includes(data.user_id)) {
      App.handler.user_emit(socket, `item_not_included`, {})
      return
    }

    for (let i = 0; i < App.banlist.user_ids.length; i++) {
      if (App.banlist.user_ids[i] === data.user_id) {
        App.banlist.user_ids.splice(i, 1)
        break
      }
    }

    await App.handler.write_banlist_file()
    App.handler.user_emit(socket, `item_removed`, {})
  }

  // Bans an ip address globally
  App.handler.public.ban_ip_address = async (socket, data) => {
    if (!socket.hue.superuser) {
      App.handler.anti_spam_ban(socket)
      return
    }

    if ((typeof data.ip_address !== `string`) || (data.ip_address.length === 0)) {
      return
    }

    if (App.banlist.ip_addresses.includes(data.ip_address)) {
      App.handler.user_emit(socket, `item_already_included`, {})
      return
    }

    App.banlist.ip_addresses.push(data.ip_address)
    await App.handler.write_banlist_file()
    await App.handler.disconnect_banned_sockets()
    App.handler.user_emit(socket, `item_included`, {})
  }

  // Unbans an ip address globally
  App.handler.public.unban_ip_address = async (socket, data) => {
    if (!socket.hue.superuser) {
      App.handler.anti_spam_ban(socket)
      return
    }

    if ((typeof data.ip_address !== `string`) || (data.ip_address.length === 0)) {
      return
    }

    if (!App.banlist.ip_addresses.includes(data.ip_address)) {
      App.handler.user_emit(socket, `item_not_included`, {})
      return
    }

    for (let i = 0; i < App.banlist.ip_addresses.length; i++) {
      if (App.banlist.ip_addresses[i] === data.ip_address) {
        App.banlist.ip_addresses.splice(i, 1)
        break
      }
    }

    await App.handler.write_banlist_file()
    App.handler.user_emit(socket, `item_removed`, {})
  }

  // Send the user_id of a username
  App.handler.public.get_user_id_by_username = async (socket, data) => {
    if (!socket.hue.superuser) {
      App.handler.anti_spam_ban(socket)
      return
    }

    if ((typeof data.username !== `string`) || (data.username.length === 0)) {
      return
    }

    let userinfo = await App.db_manager.get_user([`username`, data.username])

    if (userinfo) {
      App.handler.user_emit(socket, `user_id_received`, {
        user_id: userinfo.id,
        username: userinfo.username,
      })
    }
    else {
      App.handler.user_emit(socket, `data_not_found`, {})
    }
  }

  // Send the username of a user_id
  App.handler.public.get_username_by_user_id = async (socket, data) => {
    if (!socket.hue.superuser) {
      App.handler.anti_spam_ban(socket)
      return
    }

    if ((typeof data.user_id !== `string`) || (data.user_id.length === 0)) {
      return
    }

    let userinfo = await App.db_manager.get_user([`id`, data.user_id])

    if (userinfo) {
      App.handler.user_emit(socket, `username_received`, {
        user_id: userinfo.id,
        username: userinfo.username,
      })
    }
    else {
      App.handler.user_emit(socket, `data_not_found`, {})
    }
  }

  // Send the ip address of a connected user
  App.handler.public.get_ip_address_by_username = async (socket, data) => {
    if (!socket.hue.superuser) {
      App.handler.anti_spam_ban(socket)
      return
    }

    if ((typeof data.username !== `string`) || (data.username.length === 0)) {
      return
    }

    let ip_address = ``
    let sockets = await App.handler.get_all_sockets()
    let lower = data.username.toLowerCase()

    for (let socc of sockets) {
      if (socc && socc.hue && (typeof socc.hue.username === `string`) && (socc.hue.username.toLowerCase() === lower)) {
        ip_address = socc.hue.ip_address
        break
      }
    }

    if (ip_address) {
      App.handler.user_emit(socket, `ip_address_received`, {
        username: data.username,
        ip_address,
      })
    }
    else {
      App.handler.user_emit(socket, `data_not_found`, {})
    }
  }

  // Disconnect all sockets of a user
  App.handler.public.disconnect_user = async (socket, data) => {
    if (!socket.hue.superuser) {
      App.handler.anti_spam_ban(socket)
      return
    }

    // Without this check a missing username matched every socket that hasn't joined yet
    if ((typeof data.username !== `string`) || (data.username.length === 0)) {
      return
    }

    let sockets = await App.handler.get_all_sockets()
    let lower = data.username.toLowerCase()

    for (let socc of sockets) {
      if (socc && socc.hue && (typeof socc.hue.username === `string`) && (socc.hue.username.toLowerCase() === lower)) {
        socc.disconnect()
      }
    }
  }

  // Handles room deletion
  App.handler.public.delete_room = (socket, data) => {
    if (!socket.hue.superuser) {
      App.handler.anti_spam_ban(socket)
      return
    }

    if (socket.hue.room_id === App.config.main_room_id) {
      return
    }

    let room_id = socket.hue.room_id
    App.db_manager.delete_room(room_id)
    delete App.vars.rooms[room_id]
    let room_files = App.i.path.join(App.vars.media_root, `room`, room_id)
    App.i.fs.rmSync(room_files, {recursive: true, force: true})

    // Send everyone to the main room, otherwise clients keep trying to reconnect
    App.handler.room_emit(room_id, `redirect`, {location: `/`})
    App.handler.disconnect_room_sockets(socket)

    // Remove it from the roomlist right away
    if (Array.isArray(App.roomlist)) {
      App.roomlist = App.roomlist.filter(x => x.id !== room_id)
    }
  }

  // Enable the registration code
  App.handler.public.enable_register_code = async (socket, data) => {
    if (!socket.hue.superuser) {
      App.handler.anti_spam_ban(socket)
      return
    }

    let enabled = await App.handler.get_sconfig(`use_register_code`)

    if ((enabled !== undefined) && enabled) {
      App.handler.user_emit(socket, `already_set`, {})
      return
    }

    App.handler.update_sconfig(`use_register_code`, true)
    App.handler.user_emit(socket, `register_code_enabled`, {})
  }

  // Disable the registration code
  App.handler.public.disable_register_code = async (socket, data) => {
    if (!socket.hue.superuser) {
      App.handler.anti_spam_ban(socket)
      return
    }

    let enabled = await App.handler.get_sconfig(`use_register_code`)

    if ((enabled !== undefined) && !enabled) {
      App.handler.user_emit(socket, `already_set`, {})
      return
    }

    App.handler.update_sconfig(`use_register_code`, false)
    App.handler.user_emit(socket, `register_code_disabled`, {})
  }

  // Disable the registration code
  App.handler.public.change_register_code = (socket, data) => {
    if (!socket.hue.superuser) {
      App.handler.anti_spam_ban(socket)
      return
    }

    if (typeof data.code !== `string`) {
      return
    }

    let code = data.code.trim()

    if (!code) {
      return
    }

    App.handler.update_sconfig(`register_code`, code)
    App.handler.user_emit(socket, `register_code_changed`, {})
  }

  // Add a registration code meant to be shared to a single person
  App.handler.public.add_register_code = async (socket, data) => {
    if (!socket.hue.superuser) {
      App.handler.anti_spam_ban(socket)
      return
    }

    if (typeof data.code !== `string`) {
      return
    }

    let code = data.code.trim()

    if (!code) {
      return
    }

    try {
      let fname = `codes.json`
      let fpath = App.i.path.join(App.vars.config_root, fname)

      if (!App.i.fs.existsSync(fpath)) {
        App.i.fs.writeFileSync(fpath, ``)
      }

      let content = await App.i.fsp.readFile(fpath, `utf8`) || `[]`
      let codes = JSON.parse(content) || []
      codes = codes.filter(x => x !== code)
      codes.push(code)

      let str = JSON.stringify(codes)
      await App.i.fsp.writeFile(fpath, str)
      App.handler.user_emit(socket, `register_code_added`, {code})
    }
    catch (e) {
      App.logger.log_error(e)
    }
  }

  // Get a secret config
  App.handler.get_sconfig = async (prop) => {
    try {
      let fname = `user_config.secret.yml`
      let fpath = App.i.path.join(App.vars.config_root, fname)

      if (!App.i.fs.existsSync(fpath)) {
        return
      }

      let content = await App.i.fsp.readFile(fpath, `utf8`)
      let config = App.i.yaml.parse(content) || {}
      return config[prop]
    }
    catch (e) {
      App.logger.log_error(e)
    }
  }

  // Change a poperty in user secret config file
  App.handler.update_sconfig = async (prop, value) => {
    try {
      let fname = `user_config.secret.yml`
      let fpath = App.i.path.join(App.vars.config_root, fname)

      if (!App.i.fs.existsSync(fpath)) {
        await App.i.fsp.writeFile(fpath, ``)
      }

      let content = await App.i.fsp.readFile(fpath, `utf8`)
      let config = App.i.yaml.parse(content) || {}
      config[prop] = value

      await App.i.fsp.writeFile(fpath, App.i.yaml.stringify(config))
    }
    catch (e) {
      App.logger.log_error(e)
    }
  }

  // Store user data incase abuse/attacks happen
  App.handler.log_user_data = (socket) => {
    let date = new Date().toISOString()
    let info = `date: ${date} | username: ${socket.hue.username} | user_id: ${socket.hue.user_id} | ip: ${socket.hue.ip_address}`
    App.logger.info(info)
  }
}