module.exports = (App) => {
  // Handles message board posting
  App.handler.public.message_board_post = async (socket, data) => {
    if (!App.handler.check_limited(socket)) {
      App.handler.add_spam(socket, App.vars.limited_spam)
      return
    }

    if ((typeof data.message !== `string`) || !data.message) {
      return
    }

    if ((data.id !== undefined) && (typeof data.id !== `string`)) {
      return
    }

    if (data.id && (data.id.length > App.sconfig.max_message_id_length)) {
      return
    }

    if (data.message.length > App.config.max_message_board_post_length) {
      return
    }

    if (data.message.split(`\n`).length > App.config.max_num_newlines) {
      return
    }

    if (!data.message.trim()) {
      return
    }

    // If it's an edit
    if (data.id) {
      // Fetch link data first so the post is looked up after the wait
      let linkdata = await App.handler.process_message_links(data.message)

      if (!App.handler.check_message_board_still_allowed(socket)) {
        return
      }

      let info = await App.db_manager.get_room([`id`, socket.hue.room_id])

      if (!info) {
        return
      }

      for (let post of info.message_board_posts) {
        if (post.id === data.id) {
          if (post.user_id !== socket.hue.user_id) {
            return
          }

          post.message = data.message
          post.link_title = linkdata.title
          post.link_description = linkdata.description
          post.link_image = linkdata.image
          post.link_url = linkdata.url
          info.modified = Date.now()
          App.handler.room_emit(socket, `edited_message_board_post`, post)
          return
        }
      }

      // The post doesn't exist anymore, don't turn the edit into a new post
      App.handler.user_emit(socket, `edit_failed`, {id: data.id})
      return
    }

    let userinfo = await App.db_manager.get_user([`id`, socket.hue.user_id])

    if (!userinfo) {
      return
    }

    if (!App.handler.is_admin_or_op(socket)) {
      let diff = Date.now() - userinfo.last_message_board_post_date
      let wait = App.sconfig.message_board_wait_delay * 60 * 1000

      if (diff < wait) {
        let remaining = wait - diff
        App.handler.user_emit(socket, `message_board_wait`, {remaining})
        return
      }
    }

    // Set the date before waiting for link data, otherwise posts sent
    // during the wait would all pass the cooldown check
    userinfo.last_message_board_post_date = Date.now()

    let linkdata = await App.handler.process_message_links(data.message)

    if (!App.handler.check_message_board_still_allowed(socket)) {
      return
    }

    let item = App.handler.push_message_board_post(socket, {
      message: data.message,
      link_title: linkdata.title,
      link_description: linkdata.description,
      link_image: linkdata.image,
      link_url: linkdata.url,
    })

    App.handler.room_emit(socket, `new_message_board_post`, item)
  }

  // Things could have changed while waiting for the network
  // The user might have been kicked or banned, or the room limited or deleted
  App.handler.check_message_board_still_allowed = (socket) => {
    if (socket.hue.kicked || socket.hue.banned) {
      return false
    }

    return App.handler.check_limited(socket)
  }

  // Pushes pushing room message board posts
  App.handler.push_message_board_post = (socket, data) => {
    let item = {
      user_id: socket.hue.user_id,
      username: socket.hue.username,
      message: data.message,
      link_title: data.link_title,
      link_description: data.link_description,
      link_image: data.link_image,
      link_url: data.link_url,
      date: Date.now(),
      id: App.handler.generate_message_board_post_id(),
    }

    App.db_manager.push_item(`rooms`, socket.hue.room_id, `message_board_posts`, item)
    return item
  }

  // Generates IDs for message board posts
  App.handler.generate_message_board_post_id = () => {
    return `${Date.now()}_${App.utilz.random_sequence(3)}`
  }

  // Check if a user can modify a message board post
  App.handler.check_message_board_modify = (socket, item, info) => {
    let current_role = info.keys[item.user_id] || App.vars.default_role

    if (item.user_id !== socket.hue.user_id) {
      if (!socket.hue.superuser) {
        if (current_role === `admin`) {
          return false
        }
        else if (current_role === `op`) {
          if (socket.hue.role !== `admin`) {
            return false
          }
        }
        else if (!App.handler.is_admin_or_op(socket)) {
          return false
        }
      }
    }

    return true
  }

  // Deletes a message board post
  App.handler.public.delete_message_board_post = async (socket, data) => {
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

    for (let i = 0; i < info.message_board_posts.length; i++) {
      let item = info.message_board_posts[i]

      if (item.id === data.id) {
        if (!App.handler.check_message_board_modify(socket, item, info)) {
          App.handler.user_emit(socket, `forbidden_user`, {})
          return
        }

        info.message_board_posts.splice(i, 1)
        info.modified = Date.now()

        App.handler.room_emit(socket, `deleted_message_board_post`, {
          id: data.id,
        })

        if (item.user_id !== socket.hue.user_id) {
          App.handler.push_admin_log_message(socket, `deleted a message from the message board`)
        }

        return
      }
    }
  }

  // Bump a message board post
  App.handler.public.bump_message_board_post = async (socket, data) => {
    if (!App.handler.check_limited(socket)) {
      App.handler.add_spam(socket, App.vars.limited_spam)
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

    for (let i = 0; i < info.message_board_posts.length; i++) {
      let item = info.message_board_posts[i]

      if (item.id === data.id) {
        if (!App.handler.check_message_board_modify(socket, item, info)) {
          App.handler.user_emit(socket, `forbidden_user`, {})
          return
        }

        // Bumping uses the same cooldown as posting, otherwise it could be used to bypass it
        if (!App.handler.is_admin_or_op(socket)) {
          let userinfo = await App.db_manager.get_user([`id`, socket.hue.user_id])

          if (!userinfo) {
            return
          }

          let diff = Date.now() - userinfo.last_message_board_post_date
          let wait = App.sconfig.message_board_wait_delay * 60 * 1000

          if (diff < wait) {
            App.handler.user_emit(socket, `message_board_wait`, {remaining: wait - diff})
            return
          }

          userinfo.last_message_board_post_date = Date.now()
        }

        // The list could have changed during the wait above, don't trust the old index
        let index = info.message_board_posts.indexOf(item)

        if (index === -1) {
          return
        }

        let now = Date.now()
        item.date = now
        info.message_board_posts.splice(index, 1)
        info.message_board_posts.push(item)
        info.modified = now

        App.handler.room_emit(socket, `bumped_message_board_post`, {
          id: data.id,
          date: now,
        })

        if (item.user_id !== socket.hue.user_id) {
          App.handler.push_admin_log_message(socket, `bumped a message from the message board`)
        }

        return
      }
    }
  }

  // Remove all message board posts
  App.handler.public.clear_message_board = async (socket, data) => {
    if (!App.handler.is_admin(socket)) {
      App.handler.anti_spam_ban(socket)
      return
    }

    let info = await App.db_manager.get_room([`id`, socket.hue.room_id])

    if (!info) {
      return
    }

    info.message_board_posts = []

    App.handler.room_emit(socket, `message_board_cleared`, {
      username: socket.hue.username, user_id: socket.hue.user_id,
    })

    App.handler.push_admin_log_message(socket, `cleared the message board`)
  }
}