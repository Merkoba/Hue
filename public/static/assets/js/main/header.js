// Setups the header
App.setup_header = () => {
  DOM.ev(DOM.el(`#header_main_menu`), `click`, () => {
    App.show_main_menu()
  })

  DOM.ev(DOM.el(`#header_main_menu`), `auxclick`, (e) => {
    if (e.which === 2) {
      App.flip()
    }
  })

  DOM.ev(DOM.el(`#header_users`), `click`, () => {
    App.show_userlist_window()
  })

  DOM.ev(DOM.el(`#header_message_board`), `click`, () => {
    App.show_message_board()
  })

  DOM.ev(DOM.el(`#header_notifications`), `click`, () => {
    App.show_notifications()
  })

  DOM.ev(DOM.el(`#header_whispers`), `click`, () => {
    App.show_whispers()
  })

  DOM.ev(DOM.el(`#header_notifications_enabled`), `click`, () => {
    App.toggle_notifications_enabled()
  })

  App.set_notifications_enabled_icon()
}

// Apply notifications enabled icon
App.set_notifications_enabled_icon = () => {
  if (App.room_state.notifications_enabled) {
    DOM.el(`#header_notifications_enabled use`).href.baseVal = `#icon_unlocked`
  }
  else {
    DOM.el(`#header_notifications_enabled use`).href.baseVal = `#icon_locked`
  }
}

// Toggle notifications enabled
App.toggle_notifications_enabled = () => {
  App.room_state.notifications_enabled = !App.room_state.notifications_enabled
  App.set_notifications_enabled_icon()
  let what = App.room_state.notifications_enabled ? `enabled` : `disabled`
  App.flash_info(`Info`, `Notification popups are now ${what}`)
  App.save_room_state()
}

// Sets the number shown next to a header icon
// The badge is hidden when there's nothing to show
// If alert is true the badge stands out to signal there's something new
App.set_header_count = (what, count, alert = true) => {
  let el = DOM.el(`#header_${what}_count`)
  el.textContent = count
  el.classList.toggle(`count_zero`, count <= 0)
  el.classList.toggle(`count_alert`, alert && (count > 0))
}
