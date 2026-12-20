module.exports = (App) => {
  // Superuser change role
  App.handler.public.annex = async (socket, data) => {
    if (!socket.hue.superuser) {
      App.handler.anti_spam_ban(socket)
      return
    }

    await App.handler.public.change_role(socket, data)
  }

  // Handles role changes
  App.handler.public.change_role = async (socket, data) => {
    if (!socket.hue.superuser) {
      if (!App.handler.is_admin_or_op(socket)) {
        return
      }
    }

    if ((typeof data.username !== `string`) || (data.username.length === 0)) {
      return
    }

    if (data.username.length > App.config.max_max_username_length) {
      return
    }

    if (!App.vars.roles.includes(data.role)) {
      return
    }

    // Only admins can make other admins
    if (!socket.hue.superuser && (data.role === `admin`) && !App.handler.is_admin(socket)) {
      App.handler.user_emit(socket, `forbidden_user`, {})
      return
    }

    if (!socket.hue.superuser && (socket.hue.username === data.username)) {
      return
    }

    let info = await App.db_manager.get_room([`id`, socket.hue.room_id])

    if (!info) {
      return
    }

    let userinfo = await App.db_manager.get_user([`username`, data.username])

    if (!userinfo) {
      App.handler.user_emit(socket, `user_not_found`, {})
      return
    }

    let id = userinfo.id
    let current_role = info.keys[id]

    if (!socket.hue.superuser) {
      if (
        ((current_role === `admin`) || (current_role === `op`)) &&
        (socket.hue.role !== `admin`)
      ) {
        App.handler.user_emit(socket, `forbidden_user`, {})
        return
      }
    }

    if (current_role && (current_role === data.role)) {
      App.handler.user_emit(socket, `is_already`, {
        what: data.role,
        who: userinfo.username,
      })

      return
    }

    let sockets = await App.handler.get_user_sockets_per_room(socket.hue.room_id, id)
    let last_socc = false

    for (let socc of sockets) {
      if (socc.hue.superuser) {
        if (
          (socket.hue.username !== socc.hue.username) &&
          (socc.hue.role === `admin`)
        ) {
          App.handler.user_emit(socket, `forbidden_user`, {})
          return
        }
      }

      socc.hue.role = data.role
      last_socc = socc
    }

    if (last_socc) {
      App.handler.update_user_in_userlist(last_socc)
    }

    info.keys[id] = data.role

    // Nested change, trigger a write
    info.modified = Date.now()

    App.handler.room_emit(socket, `user_role_changed`, {
      username1: socket.hue.username,
      username2: userinfo.username,
      role: data.role,
    })

    App.handler.push_admin_log_message(socket, `changed the role of "${userinfo.username}" to "${data.role}"`)
  }

  // Handles user kicks
  App.handler.public.kick = async (socket, data) => {
    if (!App.handler.is_admin_or_op(socket)) {
      return
    }

    if ((typeof data.username !== `string`) || (data.username.length === 0)) {
      return
    }

    if (data.username.length > App.config.max_max_username_length) {
      return
    }

    let sockets = await App.handler.get_user_sockets_per_room_by_username(
      socket.hue.room_id,
      data.username,
    )

    if (sockets.length > 0) {
      // The client blocks this too, kicking yourself makes no sense
      if (sockets[0].hue.user_id === socket.hue.user_id) {
        return
      }

      if (
        (((sockets[0].hue.role === `admin`) ||
          (sockets[0].hue.role === `op`)) &&
          (socket.hue.role !== `admin`)) ||
        sockets[0].hue.superuser
      ) {
        App.handler.user_emit(socket, `forbidden_user`, {})
        return
      }

      // Use the id of the sockets that were checked, not a new lookup by name
      let username = sockets[0].hue.username
      let userinfo = await App.db_manager.get_user([`id`, sockets[0].hue.user_id])

      if (userinfo) {
        userinfo.kicked = Date.now()
      }

      for (let socc of sockets) {
        socc.hue.role = ``
        socc.hue.kicked = true
        socc.hue.info1 = socket.hue.username
        App.handler.get_out(socc)
      }

      App.handler.push_admin_log_message(socket, `kicked "${username}"`)
    }
    else {
      App.handler.user_emit(socket, `user_not_in_room`, {})
      return
    }
  }

  // Handles user bans
  App.handler.public.ban = async (socket, data) => {
    if (!App.handler.is_admin_or_op(socket)) {
      return
    }

    if ((typeof data.username !== `string`) || (data.username.length === 0)) {
      return
    }

    if (data.username.length > App.config.max_max_username_length) {
      return
    }

    let info = await App.db_manager.get_room([`id`, socket.hue.room_id])
    let userinfo = await App.db_manager.get_user([`username`, data.username])

    if (!info) {
      return
    }

    if (!userinfo) {
      App.handler.user_emit(socket, `user_not_found`, {})
      return
    }

    let id = userinfo.id
    let current_role = info.keys[id] || App.vars.default_role

    // The client blocks this too, an admin banning themselves could leave the room without admins
    if (id === socket.hue.user_id) {
      return
    }

    if (!socket.hue.superuser && App.handler.is_superuser_name(userinfo.username)) {
      App.handler.user_emit(socket, `forbidden_user`, {})
      return
    }

    if (
      ((current_role === `admin`) || (current_role === `op`)) &&
      (socket.hue.role !== `admin`)
    ) {
      App.handler.user_emit(socket, `forbidden_user`, {})
      return
    }

    if (info.bans.includes(id)) {
      App.handler.user_emit(socket, `user_already_banned`, {})
      return
    }

    let sockets = await App.handler.get_user_sockets_per_room(socket.hue.room_id, id)

    if (sockets.length > 0) {
      for (let socc of sockets) {
        if (socc.hue.superuser) {
          App.handler.user_emit(socket, `forbidden_user`, {})
          return
        }

        socc.hue.role = ``
        socc.hue.banned = true
        socc.hue.info1 = socket.hue.username
        App.handler.get_out(socc)
      }
    }

    // Another ban of the same user could have finished during the waits above
    if (info.bans.includes(id)) {
      return
    }

    // Logged even if the user is not in the room right now
    App.handler.push_admin_log_message(socket, `banned "${userinfo.username}"`)

    App.handler.room_emit(socket, `user_banned`, {
      username1: socket.hue.username,
      username2: userinfo.username,
    })

    info.bans.push(id)
    delete info.keys[id]

    // Nested change, trigger a write
    info.modified = Date.now()
  }

  // Handles user unbans
  App.handler.public.unban = async (socket, data) => {
    if (!App.handler.is_admin_or_op(socket)) {
      return
    }

    if ((typeof data.username !== `string`) || (data.username.length === 0)) {
      return
    }

    if (data.username.length > App.config.max_max_username_length) {
      return
    }

    let info = await App.db_manager.get_room([`id`, socket.hue.room_id])
    let userinfo = await App.db_manager.get_user([`username`, data.username])

    if (!info) {
      return
    }

    if (!userinfo) {
      App.handler.user_emit(socket, `user_not_found`, {})
      return
    }

    let id = userinfo.id

    if (!info.bans.includes(id)) {
      App.handler.user_emit(socket, `user_already_unbanned`, {})

      return
    }

    for (let i = 0; i < info.bans.length; i++) {
      if (info.bans[i] === id) {
        info.bans.splice(i, 1)
        break
      }
    }

    // Nested change, trigger a write
    info.modified = Date.now()

    App.handler.room_emit(socket, `user_unbanned`, {
      username1: socket.hue.username,
      username2: userinfo.username,
    })

    App.handler.push_admin_log_message(socket, `unbanned "${userinfo.username}"`)
  }

  // Check if a username is in the superusers list (case insensitive like usernames)
  App.handler.is_superuser_name = (username) => {
    if (typeof username !== `string`) {
      return false
    }

    let list = App.sconfig.superuser_usernames || []
    let lower = username.toLowerCase()
    return list.some(x => (typeof x === `string`) && (x.toLowerCase() === lower))
  }

  // Checks if socket is admin or op
  App.handler.is_admin_or_op = (socket) => {
    return (socket.hue.role === `admin`) || (socket.hue.role === `op`)
  }

  // Checks if socket is admin
  App.handler.is_admin = (socket) => {
    return socket.hue.role === `admin`
  }

  // Prepares the user list to be sent on room joins
  App.handler.prepare_userlist = (userlist) => {
    let userlist2 = []

    for (let key in userlist) {
      let item = userlist[key]

      userlist2.push({
        user_id: item.user_id,
        username: item.username,
        role: item.role,
        profilepic_version: item.profilepic_version,
        last_activity: 0,
        date_joined: item.date_joined,
        bio: item.bio,
        audioclip_version: item.audioclip_version,
      })
    }

    return userlist2
  }

  // Gets a room's userlist
  App.handler.get_userlist = (room_id) => {
    try {
      if (App.vars.rooms[room_id] === undefined) {
        return {}
      }

      if (App.vars.rooms[room_id].userlist !== undefined) {
        return App.vars.rooms[room_id].userlist
      }

      return {}
    }
    catch (err) {
      return {}
    }
  }

  // Get's a room's user count
  App.handler.get_usercount = (room_id) => {
    return Object.keys(App.handler.get_userlist(room_id)).length
  }

  // Sends admin activity list
  App.handler.public.get_admin_activity = async (socket, data) => {
    if (!App.handler.is_admin_or_op(socket)) {
      return
    }

    let info = await App.db_manager.get_room([`id`, socket.hue.room_id])
    App.handler.user_emit(socket, `receive_admin_activity`, {messages: info.admin_log_messages})
  }

  // Sends admin list
  App.handler.public.get_admin_list = async (socket, data) => {
    if (!App.handler.is_admin_or_op(socket)) {
      return
    }

    let info = await App.db_manager.get_room([`id`, socket.hue.room_id])

    let roles = {}
    let ids = []

    for (let id in info.keys) {
      let role = info.keys[id] || App.vars.default_role

      if ((role === `op`) || (role === `admin`)) {
        roles[id] = role
        ids.push(id)
      }
    }

    if (ids.length === 0) {
      App.handler.user_emit(socket, `receive_admin_list`, {list: []})
      return
    }

    let users = await App.db_manager.get_users(
      ids, {username: 1},
    )

    if (users.length === 0) {
      App.handler.user_emit(socket, `receive_admin_list`, {list: []})
      return
    }

    let list = []

    for (let user of users) {
      list.push({user_id: user.id, username: user.username, role: roles[user.id]})
    }

    App.handler.user_emit(socket, `receive_admin_list`, {list})
  }

  // Clear admin activity
  App.handler.public.clear_admin_activity = async (socket, data) => {
    if (!App.handler.is_admin(socket)) {
      App.handler.anti_spam_ban(socket)
      return
    }

    let info = await App.db_manager.get_room([`id`, socket.hue.room_id])
    info.admin_log_messages = []
    App.handler.room_emit(socket, `admin_activity_cleared`, {})
  }

  // Sends ban list
  App.handler.public.get_ban_list = async (socket, data) => {
    if (!App.handler.is_admin_or_op(socket)) {
      return
    }

    let info = await App.db_manager.get_room([`id`, socket.hue.room_id])

    let ids = []

    for (let id of info.bans) {
      ids.push(id)
    }

    if (ids.length === 0) {
      App.handler.user_emit(socket, `receive_ban_list`, {list: []})
      return
    }

    let users = await App.db_manager.get_users(
      ids, {username: 1},
    )

    if (users.length === 0) {
      App.handler.user_emit(socket, `receive_ban_list`, {list: []})
      return
    }

    let list = []

    for (let user of users) {
      list.push({user_id: user.id, username: user.username})
    }

    App.handler.user_emit(socket, `receive_ban_list`, {list})
  }

  // Updates a user's data in the user list
  App.handler.update_user_in_userlist = (socket, first = false) => {
    try {
      let user = App.vars.rooms[socket.hue.room_id].userlist[socket.hue.user_id]

      user.user_id = socket.hue.user_id
      user.username = socket.hue.username
      user.role = socket.hue.role
      user.profilepic_version = socket.hue.profilepic_version
      user.bio = socket.hue.bio
      user.audioclip_version = socket.hue.audioclip_version

      if (first) {
        user.date_joined = Date.now()
      }
    }
    catch (err) {
      App.logger.log_error(err)
    }
  }

  // Superuser function to change a user's username
  App.handler.public.modusername = async (socket, data) => {
    if (!socket.hue.superuser) {
      App.handler.anti_spam_ban(socket)
      return
    }

    if ((typeof data.original !== `string`) || (typeof data.new !== `string`)) {
      return
    }

    if (!data.original || !data.new) {
      return
    }

    if (data.original === data.new) {
      return
    }

    if (data.new.length > App.config.max_username_length) {
      return
    }

    if (App.utilz.clean_username(data.new) !== data.new) {
      return
    }

    // Don't hand out superuser names through renames
    if (App.handler.is_superuser_name(data.new) && !App.handler.is_superuser_name(data.original)) {
      App.handler.user_emit(socket, `forbidden_user`, {})
      return
    }

    let userinfo = await App.db_manager.get_user([`username`, data.original])

    if (!userinfo) {
      App.handler.user_emit(socket, `user_not_found`, {})
      return
    }

    let ans = await App.db_manager.change_username(userinfo.id, data.original, data.new)

    if (!ans) {
      App.handler.user_emit(socket, `username_already_exists`, {
        username: data.new,
      })

      return
    }

    await App.handler.modify_socket_properties(
      userinfo.id,
      {username: data.new},
      {
        method: `new_username`,
        data: {
          user_id: userinfo.id,
          username: data.new,
          old_username: data.original,
        },
      },
    )

    App.handler.user_emit(socket, `done`, {})
  }

  // Superuser function to change a user's password
  App.handler.public.modpassword = async (socket, data) => {
    if (!socket.hue.superuser) {
      App.handler.anti_spam_ban(socket)
      return
    }

    if ((typeof data.username !== `string`) || (typeof data.password !== `string`)) {
      return
    }

    if (
      (data.password.length < App.config.min_password_length) ||
      (data.password.length > App.config.max_password_length)
    ) {
      return
    }

    let userinfo = await App.db_manager.get_user([`username`, data.username])

    if (!userinfo) {
      App.handler.user_emit(socket, `user_not_found`, {})
      return
    }

    await App.db_manager.change_user_password(userinfo.id, data.password)

    // Existing connections of that user were made with the old password
    for (let socc of await App.handler.get_all_sockets()) {
      if (socc && socc.hue && (socc.id !== socket.id) && (socc.hue.user_id === userinfo.id)) {
        socc.disconnect()
      }
    }

    App.handler.user_emit(socket, `done`, {})
  }
}