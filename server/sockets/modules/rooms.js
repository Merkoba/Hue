module.exports = (App) => {
  // Handles room creation
  App.handler.public.create_room = async (socket, data) => {
    if (!socket.hue.superuser) {
      App.handler.anti_spam_ban(socket)
      return
    }

    if (typeof data.name !== `string`) {
      return
    }

    if (
      (data.name.length === 0) ||
      (data.name.length > App.config.max_room_name_length)
    ) {
      return
    }

    if (data.name !== App.utilz.single_space(data.name)) {
      return
    }

    // Only pass known fields, the id is always generated
    let ans = await App.db_manager.create_room({
      name: data.name,
      public: data.public !== false,
      user_id: socket.hue.user_id,
    })

    // Show it in the roomlist right away
    await App.handler.refresh_roomlist()
    App.handler.user_emit(socket, `room_created`, {id: ans.id})
  }

  // Get rooms data to update in client
  App.handler.public.get_roomlist = (socket, data) => {
    App.handler.user_emit(socket, `receive_roomlist`, {
      // It might not be built yet right after the server starts
      roomlist: App.roomlist || [],
    })
  }
}