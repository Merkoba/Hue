// Loads YouTube script or creates players
App.load_youtube = async (what = ``) => {
  if (App.youtube_loaded) {
    if (App.youtube_tv_player_requested && App.youtube_tv_player) {
      App.create_youtube_tv_player()
    }

    return
  }

  if (App.youtube_loading) {
    return
  }

  App.youtube_loading = true

  try {
    await App.load_script(`https://www.youtube.com/iframe_api`)
  }
  catch (err) {
    // Blocked or network error, allow a retry on the next request
    App.youtube_loading = false
    App.player_load_failed(`YouTube`)
    return
  }

  App.youtube_loaded = true
}

// A player script couldn't be loaded
App.player_load_failed = (name) => {
  DOM.hide(`#media_tv_loading`)
  App.hide_media_info_loading(`tv`)
  App.checkmsg(`The ${name} player could not be loaded`)
}

// Create tv YouTube player
App.create_youtube_tv_player = () => {
  App.youtube_tv_player_requested = false
  let html = `<div id='media_youtube_tv' class='video_frame'></div>`
  DOM.el(`#media_youtube_tv_container`).innerHTML = html
  App.add_tv_media_info(`youtube`)

  App.yt_tv_player = new YT.Player(`media_youtube_tv`, {
    events: {
      onReady: App.on_youtube_tv_player_ready,
    },
    playerVars: {
      iv_load_policy: 3,
      rel: 0,
      width: 640,
      height: 360,
      autoplay: 0,
    },
  })
}

// This gets executed when the YouTube iframe API is ready
onYouTubeIframeAPIReady = () => {
  if (App.youtube_tv_player_requested) {
    App.create_youtube_tv_player()
  }
}

// This gets executed when the tv YouTube player is ready
App.on_youtube_tv_player_ready = () => {
  App.youtube_tv_player = App.yt_tv_player

  if (App.youtube_tv_player_request) {
    App.change_media(App.youtube_tv_player_request)
    App.youtube_tv_player_request = false
  }
}

// Centralized function to request media player creation
// For instance, if there's a YouTube tv change,
// if the YouTube player is not created, this function gets triggered
// Then the respective script gets loaded if it's not loaded yet,
// and the player gets created
// A change event is called after player creation
App.request_media = (player, args) => {
  App[`${player}_requested`] = true
  App[`${player}_request`] = args

  if (player === `video_tv_player`) {
    App.start_video_player()
  }
  else if (player === `youtube_tv_player`) {
    App.load_youtube()
  }
  else if (player === `twitch_tv_player`) {
    App.start_twitch()
  }
}

// Function to add a frame info after creating a player
App.add_tv_media_info = (type) => {
  let id = `media_${type}_tv_container`
  App.append_media_info(`#${id}`, `tv`, type)
}

// Loads Twitch script and creates player
App.start_twitch = async () => {
  if (App.twitch_loaded) {
    if (App.twitch_tv_player_requested && App.twitch_tv_player) {
      App.create_twitch_tv_player()
    }

    return
  }

  if (App.twitch_loading) {
    return
  }

  App.twitch_loading = true

  try {
    await App.load_script(`https://player.twitch.tv/js/embed/v1.js`)
  }
  catch (err) {
    // Blocked or network error, allow a retry on the next request
    App.twitch_loading = false
    App.player_load_failed(`Twitch`)
    return
  }

  App.twitch_loaded = true

  if (App.twitch_tv_player_requested) {
    App.create_twitch_tv_player()
  }
}

// Creates the tv Twitch player
App.create_twitch_tv_player = () => {
  App.twitch_tv_player_requested = false
  let c = App.current_tv()
  let channel = `dummy`

  if (c.type === `twitch`) {
    let info = App.utilz.get_twitch_id(c.source)

    if (info) {
      channel = info[1]
    }
  }

  try {
    let twch_tv_player = new Twitch.Player(`media_twitch_tv_container`, {
      width: 640,
      height: 360,
      autoplay: false,
      channel,
    })

    DOM.ev(twch_tv_player, Twitch.Player.READY, () => {
      App.twitch_tv_player = twch_tv_player

      let iframe = DOM.el(`#media_twitch_tv_container iframe`)
      iframe.id = `media_twitch_tv`
      iframe.classList.add(`video_frame`)
      App.add_tv_media_info(`twitch`)

      if (App.twitch_tv_player_request) {
        App.change_media(App.twitch_tv_player_request)
        App.twitch_tv_player_request = false
      }
    })
  }
  catch (err) {
    App.utilz.loginfo(`Twitch failed to load`)
  }
}

// Start the media video player
App.start_video_player = () => {
  let s = App.template_media_video_tv({
    info: App.get_media_info_html(`tv`, `video`),
    poster: App.config.video_poster,
  })

  DOM.el(`#media_video_tv_container`).innerHTML = s
  App.add_tv_media_info(`video`)
  App.video_tv_player = true
  App.change_media(App.video_tv_player_request)
  App.video_tv_player_request = false
}