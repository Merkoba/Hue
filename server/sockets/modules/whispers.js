module.exports = (App) => {
  // Handles whispers
  App.handler.public.whisper = async (socket, data) => {
    if ((data.type !== `user`) && (data.type !== `system_broadcast`)) {
      return
    }

    if (data.type === `system_broadcast`) {
      if (!socket.hue.superuser) {
        App.handler.anti_spam_ban(socket)
        return
      }
    }

    if (data.type === `user`) {
      if (!App.handler.check_limited(socket)) {
        App.handler.add_spam(socket, App.vars.limited_spam)
        return
      }

      if (!Array.isArray(data.usernames) || (data.usernames.length === 0)) {
        return
      }

      if (data.usernames.length > App.config.max_whisper_users) {
        return
      }

      for (let username of data.usernames) {
        if (
          (typeof username !== `string`) ||
          !username.length ||
          (username.length > App.config.max_max_username_length)
        ) {
          return
        }
      }
    }

    if (typeof data.message !== `string`) {
      return
    }

    // Blank messages (only spaces or newlines) are not allowed
    if (!data.message.trim()) {
      return
    }

    if (data.message.length > App.config.max_whispers_post_length) {
      return
    }

    if (data.message.split(`\n`).length > App.config.max_num_newlines) {
      return
    }

    let users = []

    if (data.type === `user`) {
      // Usernames are case insensitive, 'Bob' and 'bob' must not deliver twice
      let usernames = []
      let seen = new Set()

      for (let username of data.usernames) {
        let lower = username.toLowerCase()

        if (!seen.has(lower)) {
          seen.add(lower)
          usernames.push(username)
        }
      }

      // Big messages and many receivers count more, like chat messages do
      let spam = parseInt(data.message.length / App.sconfig.anti_spam_chat_chunks) +
        parseInt(usernames.length / 4)

      if (spam > 0) {
        if (!App.handler.add_spam(socket, spam)) {
          return
        }
      }

      for (let username of usernames) {
        let sockets = await App.handler.get_user_sockets_per_room_by_username(
          socket.hue.room_id,
          username,
        )

        if (sockets.length > 0) {
          users.push({
            user_id: sockets[0].hue.user_id,
            username: sockets[0].hue.username,
          })

          for (let socc of sockets) {
            App.handler.user_emit(socc, `whisper`, {
              room: socket.hue.room_id,
              user_id: socket.hue.user_id,
              username: socket.hue.username,
              message: data.message,
              type: data.type,
            })
          }
        }
        else {
          App.handler.user_emit(socket, `user_not_in_room`, {})
        }
      }

      // Nobody received it
      if (users.length === 0) {
        return
      }

      App.handler.user_emit(socket, `whisper_sent`, {
        type: data.type,
        message: data.message,
        users,
      })
    }
    else if (data.type === `system_broadcast`) {
      App.handler.system_emit(socket, `system_broadcast`, {
        username: App.sconfig.system_username,
        message: data.message,
        type: data.type,
      })
    }
  }
}