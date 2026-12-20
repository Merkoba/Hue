module.exports = (App) => {
  // Pending chat messages per user
  // Messages wait for link previews (network), so they're processed in order per user,
  // otherwise a message with a slow link would arrive after a later message
  let chat_queues = {}
  let max_chat_queue = 10

  // Handles chat messages
  App.handler.public.sendchat = (socket, data) => {
    let key = socket.hue.user_id
    let queue = chat_queues[key]

    if (!queue) {
      queue = chat_queues[key] = {promise: Promise.resolve(), size: 0}
    }

    if (queue.size >= max_chat_queue) {
      return
    }

    queue.size += 1

    queue.promise = queue.promise
      .then(() => App.handler.do_sendchat(socket, data))
      .catch((err) => App.logger.log_error(err))
      .finally(() => {
        queue.size -= 1

        if (queue.size === 0) {
          delete chat_queues[key]
        }
      })

    return queue.promise
  }

  // Process a chat message (new or edit)
  App.handler.do_sendchat = async (socket, data) => {
    if (!App.handler.check_limited(socket)) {
      App.handler.add_spam(socket, App.vars.limited_spam)
      return
    }

    if (typeof data.message !== `string`) {
      return
    }

    // Blank messages (only spaces or newlines) are not allowed
    if (!data.message.trim()) {
      return
    }

    if (data.message.length > App.config.max_input_length) {
      return
    }

    // Return if too spammy
    let spam_level = App.handler.get_spam_level(socket)

    if (spam_level >= App.sconfig.anti_spam_chat_limit) {
      return
    }

    let lines = data.message.split(`\n`)

    if (lines.length > App.config.max_num_newlines) {
      return
    }

    // Add spam every other line
    if (lines.length > 1) {
      let n = parseInt(lines.length / 2)
      App.handler.add_spam(socket, n)
    }

    // Add chunk spam
    if (data.message.length >= App.sconfig.anti_spam_chat_chunks) {
      let n = parseInt(data.message.length / App.sconfig.anti_spam_chat_chunks)
      App.handler.add_spam(socket, n)
    }

    // Check last message date spam
    if (Date.now() - socket.hue.last_chat_message <= App.sconfig.anti_spam_chat_delay) {
      App.handler.add_spam(socket)
    }

    let quote = data.quote || ``
    let quote_username = data.quote_username || ``
    let quote_user_id = data.quote_user_id || ``
    let quote_id = data.quote_id || ``

    for (let q of [quote, quote_username, quote_user_id, quote_id]) {
      if (typeof q !== `string`) {
        return
      }
    }

    if ((data.edit_id !== undefined) && (typeof data.edit_id !== `string`)) {
      return
    }

    if (quote.length > App.config.quote_max_length + 10) {
      return
    }

    if (quote.split(`\n`).length >= 2) {
      return
    }

    // Old usernames can be longer than the current limit
    if (quote_username.length > App.config.max_max_username_length) {
      return
    }

    if (quote_user_id.length > App.sconfig.max_user_id_length) {
      return
    }

    if (quote_id.length > App.sconfig.max_message_id_length) {
      return
    }

    let id, date, edited, username, likes

    // Fetch link data first, so the edit below works on the current
    // state of the log (it could change while waiting for the network)
    let linkdata = await App.handler.process_message_links(data.message)

    // Things could have changed while waiting in the queue or for the network
    // The user might have been kicked or banned, or the room limited or deleted
    if (socket.hue.kicked || socket.hue.banned) {
      return
    }

    if (!App.handler.check_limited(socket)) {
      return
    }

    let info = await App.db_manager.get_room([`id`, socket.hue.room_id])

    if (!info) {
      return
    }

    if (!data.edit_id) {
      if (quote) {
        // Don't trust the client about who is being quoted, else replies
        // could be attributed to (and highlight) arbitrary users
        let quoted

        for (let msg of info.log_messages) {
          if (msg.data.id && (msg.data.id === quote_id)) {
            quoted = msg
            break
          }
        }

        if (quoted) {
          if (!quoted.data.user_id) {
            return
          }

          quote_user_id = quoted.data.user_id
          quote_username = quoted.data.username
        }
        else {
          // The quoted message is not in the log anymore
          // At least the user must exist and the username must match
          let quoted_user = await App.db_manager.get_user([`id`, quote_user_id])

          if (!quoted_user) {
            return
          }

          quote_username = quoted_user.username
        }
      }
      else {
        // Quote data only makes sense with a quote
        quote_username = ``
        quote_user_id = ``
        quote_id = ``
      }
    }

    if (data.edit_id) {
      for (let i = 0; i < info.log_messages.length; i++) {
        // Only chat messages can be edited this way (media comments have their own edit)
        if (info.log_messages[i].type !== `chat`) {
          continue
        }

        if (info.log_messages[i].data.id === data.edit_id) {
          if (info.log_messages[i].data.user_id !== socket.hue.user_id) {
            return
          }

          info.log_messages[i].data.edited = true
          info.log_messages[i].data.message = data.message
          info.log_messages[i].data.link_title = linkdata.title
          info.log_messages[i].data.link_description = linkdata.description
          info.log_messages[i].data.link_image = linkdata.image
          info.log_messages[i].data.link_url = linkdata.url
          info.modified = Date.now()

          date = info.log_messages[i].data.date
          id = data.edit_id
          username = info.log_messages[i].data.username
          edited = true
          quote = info.log_messages[i].data.quote
          quote_username = info.log_messages[i].data.quote_username
          quote_user_id = info.log_messages[i].data.quote_user_id
          quote_id = info.log_messages[i].data.quote_id
          likes = info.log_messages[i].data.likes

          break
        }
      }

      if (!edited) {
        // The message was deleted or is too old, let the client know the edit failed
        App.handler.user_emit(socket, `edit_failed`, {id: data.edit_id})
        return
      }
    }
    else {
      date = Date.now()
      id = App.handler.generate_message_id()
      username = socket.hue.username
      edited = false
      likes = []
    }

    App.handler.room_emit(socket, `chat_message`, {
      id,
      user_id: socket.hue.user_id,
      username,
      message: data.message,
      date,
      link_title: linkdata.title,
      link_description: linkdata.description,
      link_image: linkdata.image,
      link_url: linkdata.url,
      edited,
      just_edited: edited,
      quote,
      quote_username,
      quote_user_id,
      quote_id,
      likes,
    })

    if (!data.edit_id) {
      let message = {
        type: `chat`,
        data: {
          id,
          date,
          user_id: socket.hue.user_id,
          username,
          message: data.message,
          link_title: linkdata.title,
          link_description: linkdata.description,
          link_image: linkdata.image,
          link_url: linkdata.url,
          edited,
          quote,
          quote_username,
          quote_user_id,
          quote_id,
          likes,
        },
      }

      App.db_manager.push_item(`rooms`, socket.hue.room_id, `log_messages`, message)
    }

    // Update last message date
    App.handler.modify_socket_properties(socket.hue.user_id, {last_chat_message: Date.now()})
  }

  // Generates IDs for messages
  App.handler.generate_message_id = () => {
    return `${Date.now()}_${App.utilz.random_sequence(3)}`
  }

  // Deletes a message
  App.handler.public.delete_message = async (socket, data) => {
    if ((typeof data.id !== `string`) || !data.id) {
      return
    }

    if (data.id.length > App.sconfig.max_message_id_length) {
      return
    }

    let info = await App.db_manager.get_room([`id`, socket.hue.room_id])

    if (!info) {
      return
    }

    let messages = info.log_messages

    let message
    let message_id
    let message_user_id
    let message_index
    let message_username
    let deleted = false

    for (let i = 0; i < messages.length; i++) {
      let msg = messages[i]

      if (msg.data.id && (msg.data.id === data.id)) {
        message = msg
        message_index = i
        message_id = msg.data.id
        message_user_id = msg.data.user_id
        break
      }
    }

    if (message) {
      if (!message.data.user_id) {
        if (!App.handler.is_admin_or_op(socket)) {
          return
        }

        deleted = true
        messages.splice(message_index, 1)
      }
      else if (message.data.user_id !== socket.hue.user_id) {
        if (!App.handler.is_admin_or_op(socket)) {
          return
        }

        // The account might not exist anymore, the message can still be deleted
        let userinfo = await App.db_manager.get_user([`id`, message.data.user_id])
        let id = message.data.user_id
        let current_role = info.keys[id] || App.vars.default_role
        message_username = userinfo ? userinfo.username : message.data.username || `unknown`

        if (!socket.hue.superuser) {
          if (current_role === `admin`) {
            App.handler.user_emit(socket, `forbidden_user`, {})
            return
          }
          else if (current_role === `op`) {
            if (socket.hue.role !== `admin`) {
              App.handler.user_emit(socket, `forbidden_user`, {})
              return
            }
          }
          else if (!App.handler.is_admin_or_op(socket)) {
            App.handler.user_emit(socket, `forbidden_user`, {})
            return
          }
        }

        // Read the list again, it could have been replaced during the wait above
        // (deleting above, below, or by user creates a new list)
        messages = info.log_messages

        for (let i = 0; i < messages.length; i++) {
          let msg = messages[i]

          if (msg.data.id && (msg.data.id === data.id)) {
            deleted = true
            messages.splice(i, 1)
            break
          }
        }
      }
      else {
        deleted = true
        messages.splice(message_index, 1)
      }

      if (deleted) {
        info.modified = Date.now()
        App.handler.delete_log_media_files(socket.hue.room_id, [message])

        App.handler.room_emit(socket, `message_deleted`, {
          user_id: socket.hue.user_id,
          username: socket.hue.username,
          id: message_id,
        })

        if ((message_user_id !== socket.hue.user_id) && message_username) {
          App.handler.push_admin_log_message(socket, `deleted a message from "${message_username}"`)
        }
      }
    }
  }

  // Deletes a group of messages in one go
  // Same permission rules as single message deletion
  // Produces a single admin log entry per affected user
  App.handler.public.delete_message_group = async (socket, data) => {
    if (!Array.isArray(data.ids) || (data.ids.length === 0)) {
      return
    }

    if (data.ids.length > App.config.max_same_post_messages) {
      return
    }

    for (let id of data.ids) {
      if ((typeof id !== `string`) || !id) {
        return
      }

      if (id.length > App.sconfig.max_message_id_length) {
        return
      }
    }

    let info = await App.db_manager.get_room([`id`, socket.hue.room_id])

    if (!info) {
      return
    }

    let ids = new Set(data.ids)
    let is_staff = App.handler.is_admin_or_op(socket)

    // user_id -> username, or false if the user can't be targeted
    let allowed = {}

    for (let msg of info.log_messages) {
      let user_id = msg.data.user_id

      if (!msg.data.id || !ids.has(msg.data.id)) {
        continue
      }

      if (!user_id || (user_id === socket.hue.user_id) || (user_id in allowed)) {
        continue
      }

      allowed[user_id] = false

      if (!is_staff) {
        continue
      }

      // The account might not exist anymore, the messages can still be deleted
      let userinfo = await App.db_manager.get_user([`id`, user_id])

      if (!socket.hue.superuser) {
        let current_role = info.keys[user_id] || App.vars.default_role

        if ((current_role === `admin`) || ((current_role === `op`) && (socket.hue.role !== `admin`))) {
          continue
        }
      }

      allowed[user_id] = userinfo ? userinfo.username : msg.data.username || `unknown`
    }

    // Read the list after the awaits above so it's not stale
    let messages = info.log_messages
    let deleted_ids = []
    let deleted_messages = []
    let num_own = 0
    let num_system = 0
    let num_users = {}

    for (let i = messages.length - 1; i >= 0; i--) {
      let msg = messages[i]

      if (!msg.data.id || !ids.has(msg.data.id)) {
        continue
      }

      let user_id = msg.data.user_id

      if (!user_id) {
        if (!is_staff) {
          continue
        }

        num_system += 1
      }
      else if (user_id === socket.hue.user_id) {
        num_own += 1
      }
      else if (allowed[user_id]) {
        let username = allowed[user_id]
        num_users[username] = (num_users[username] || 0) + 1
      }
      else {
        continue
      }

      deleted_ids.push(msg.data.id)
      deleted_messages.push(msg)
      messages.splice(i, 1)
    }

    if (deleted_ids.length === 0) {
      if (Object.values(allowed).includes(false)) {
        App.handler.user_emit(socket, `forbidden_user`, {})
      }

      return
    }

    info.modified = Date.now()
    App.handler.delete_log_media_files(socket.hue.room_id, deleted_messages)

    for (let id of deleted_ids) {
      App.handler.room_emit(socket, `message_deleted`, {
        user_id: socket.hue.user_id,
        username: socket.hue.username,
        id,
      })
    }

    if (num_own > 0) {
      App.handler.push_admin_log_message(socket, `deleted a group of their own messages (${num_own})`)
    }

    for (let username in num_users) {
      App.handler.push_admin_log_message(socket, `deleted a group of messages from "${username}" (${num_users[username]})`)
    }

    if (num_system > 0) {
      App.handler.push_admin_log_message(socket, `deleted a group of system messages (${num_system})`)
    }
  }

  // Deletes all messages and remove media
  App.handler.public.clear_log = async (socket, data) => {
    if (!App.handler.is_admin(socket)) {
      App.handler.anti_spam_ban(socket)
      return
    }

    let info = await App.db_manager.get_room([`id`, socket.hue.room_id])

    if (!info) {
      return
    }

    info.log_messages = []

    App.handler.room_emit(socket, `log_cleared`, {
      user_id: socket.hue.user_id,
      username: socket.hue.username,
    })

    await App.handler.delete_media_files(socket.hue.room_id, `image`)
    await App.handler.delete_media_files(socket.hue.room_id, `tv`)
    await App.handler.push_admin_log_message(socket, `cleared the log`)
  }

  // Deletes all messages above a message
  App.handler.public.delete_messages_above = async (socket, data) => {
    if (!App.handler.is_admin(socket)) {
      App.handler.anti_spam_ban(socket)
      return
    }

    if ((typeof data.id !== `string`) || !data.id) {
      return
    }

    if (data.id.length > App.sconfig.max_message_id_length) {
      return
    }

    let info = await App.db_manager.get_room([`id`, socket.hue.room_id])

    if (!info) {
      return
    }

    for (let i = 0; i < info.log_messages.length; i++) {
      let message = info.log_messages[i]

      if (message.data.id === data.id) {
        let removed = info.log_messages.slice(0, i)
        info.log_messages = info.log_messages.slice(i)
        App.handler.delete_log_media_files(socket.hue.room_id, removed)

        // The date lets clients that don't have the message anymore still apply this
        App.handler.room_emit(socket, `deleted_messages_above`, {
          user_id: socket.hue.user_id,
          username: socket.hue.username,
          id: data.id,
          date: message.data.date,
        })

        App.handler.push_admin_log_message(socket, `deleted messages above`)
        return
      }
    }
  }

  // Deletes all messages above a message
  App.handler.public.delete_messages_below = async (socket, data) => {
    if (!App.handler.is_admin(socket)) {
      App.handler.anti_spam_ban(socket)
      return
    }

    if ((typeof data.id !== `string`) || !data.id) {
      return
    }

    if (data.id.length > App.sconfig.max_message_id_length) {
      return
    }

    let info = await App.db_manager.get_room([`id`, socket.hue.room_id])

    if (!info) {
      return
    }

    for (let i = 0; i < info.log_messages.length; i++) {
      let message = info.log_messages[i]

      if (message.data.id === data.id) {
        let removed = info.log_messages.slice(i + 1)
        info.log_messages = info.log_messages.slice(0, i + 1)
        App.handler.delete_log_media_files(socket.hue.room_id, removed)

        App.handler.room_emit(socket, `deleted_messages_below`, {
          user_id: socket.hue.user_id,
          username: socket.hue.username,
          id: data.id,
          date: message.data.date,
        })

        App.handler.push_admin_log_message(socket, `deleted messages below`)
        return
      }
    }
  }

  // Delete all messages from a specific user
  App.handler.public.delete_messages_from_user = async (socket, data) => {
    if ((typeof data.user_id !== `string`) || !data.user_id) {
      return
    }

    if (!App.handler.is_admin_or_op(socket)) {
      if (data.user_id !== socket.hue.user_id) {
        App.handler.anti_spam_ban(socket)
        return
      }
    }

    let info = await App.db_manager.get_room([`id`, socket.hue.room_id])

    if (!info) {
      return
    }

    if (data.user_id.length > App.sconfig.max_user_id_length) {
      return
    }

    // The account might not exist anymore, the messages can still be deleted
    let userinfo = await App.db_manager.get_user([`id`, data.user_id])

    if (!userinfo) {
      let message = info.log_messages.find(x => x.data.user_id === data.user_id)

      if (!message) {
        return
      }

      userinfo = {id: data.user_id, username: message.data.username || `unknown`}
    }

    // Same role hierarchy as single message deletion
    if ((userinfo.id !== socket.hue.user_id) && !socket.hue.superuser) {
      let current_role = info.keys[userinfo.id] || App.vars.default_role

      if ((current_role === `admin`) || ((current_role === `op`) && (socket.hue.role !== `admin`))) {
        App.handler.user_emit(socket, `forbidden_user`, {})
        return
      }
    }

    let new_messages = []
    let removed = []

    for (let message of info.log_messages) {
      if (message.data.user_id !== data.user_id) {
        new_messages.push(message)
      }
      else {
        removed.push(message)
      }
    }

    let num_deleted = removed.length
    info.log_messages = new_messages
    App.handler.delete_log_media_files(socket.hue.room_id, removed)

    App.handler.room_emit(socket, `deleted_messages_user`, {
      user_id: userinfo.id,
      username: userinfo.username,
    })

    if (userinfo.id !== socket.hue.user_id) {
      App.handler.push_admin_log_message(socket, `deleted messages from "${userinfo.username}"`)
    }
    else if (num_deleted > 0) {
      App.handler.push_admin_log_message(socket, `deleted all their own messages (${num_deleted})`)
    }
  }

  // Like or Unlike a message
  App.handler.public.like_message = async (socket, data) => {
    if ((typeof data.id !== `string`) || !data.id) {
      return
    }

    if (data.id.length > App.sconfig.max_message_id_length) {
      return
    }

    if ((data.type !== `like`) && (data.type !== `unlike`)) {
      return
    }

    if (!App.handler.check_limited(socket)) {
      App.handler.add_spam(socket, App.vars.limited_spam)
      return
    }

    let info = await App.db_manager.get_room([`id`, socket.hue.room_id])

    if (!info) {
      return
    }

    for (let i = 0; i < info.log_messages.length; i++) {
      if (info.log_messages[i].data.id === data.id) {
        // Older messages might not have a likes list
        if (!Array.isArray(info.log_messages[i].data.likes)) {
          info.log_messages[i].data.likes = []
        }

        if (info.log_messages[i].data.likes) {
          let included = info.log_messages[i].data.likes.some(x => x.user_id === socket.hue.user_id)
          let type

          let obj = {
            date: Date.now(),
            user_id: socket.hue.user_id,
            username: socket.hue.username,
          }

          if (!included) {
            if (data.type === `unlike`) {
              return
            }

            if (info.log_messages[i].data.likes.length >= App.config.max_likes) {
              return
            }

            type = `like`

            info.log_messages[i].data.likes.push(obj)
          }
          else {
            if (data.type === `like`) {
              return
            }

            type = `unlike`

            info.log_messages[i].data.likes = info.log_messages[i].data.likes.filter(x => x.user_id !== socket.hue.user_id)
          }

          info.modified = Date.now()
          App.handler.room_emit(socket, `liked_message`, {id: data.id, obj, type})
        }

        return
      }
    }
  }
}