// Setups more footer elements
App.setup_footer = () => {
  let media = [`image`, `tv`]

  for (let type of media) {
    let mstring = App.media_string(type)
    let icon = DOM.el(`#footer_${type}_icon`)
    icon.title = `Change ${mstring}\nShift+Click to show upload dialog\nCtrl+Click to show upload dialog`

    if (type === `image`) {
      icon.title += `\nMiddle Click to view last image`
    }

    DOM.ev(icon, `click`, (e) => {
      if (e.shiftKey || e.ctrlKey) {
        App[`show_upload_${type}`]()
      }
      else {
        App.show_media_picker(type)
      }
    })

    DOM.ev(icon, `auxclick`, (e) => {
      if (e.button === 1) {
        if (type === `image`) {
          App.show_modal_image()
        }
      }
    })

    let toggle = DOM.el(`#footer_${type}_toggle`)
    toggle.title = `Show/Hide ${mstring}`

    DOM.ev(toggle, `click`, () => {
      App.set_media_enabled({type, what: !App.room_state[`${type}_enabled`]})
    })

    let lock = DOM.el(`#footer_${type}_lock`)

    if (lock) {
      lock.title = `${mstring} won't change if locked`
    }

    let list = DOM.el(`#footer_${type}_list`)

    if (list) {
      list.title = `List of recent ${mstring} changes\nShift+Click to load next\nMiddle Click to load previous`
    }

    // Add event delegation for lock and list buttons in case they are dynamically created inside modal titlebars
    DOM.ev(document.body, `click`, (e) => {
      let l_lock = e.target.closest(`#footer_${type}_lock`) || e.target.closest(`#menu_${type}_lock`)

      if (l_lock) {
        App.set_media_locked({type, what: !App[`${type}_locked`]})
      }

      let l_list = e.target.closest(`#footer_${type}_list`) || e.target.closest(`#menu_${type}_list`)

      if (l_list) {
        if (e.shiftKey || e.ctrlKey) {
          App.load_next_media(type)
          return
        }

        App[`msg_${type}_picker`].close()

        if (App[`show_${type}_list`]) {
          App[`show_${type}_list`]()
        }
      }
    })

    DOM.ev(document.body, `auxclick`, (e) => {
      let l_list = e.target.closest(`#footer_${type}_list`) || e.target.closest(`#menu_${type}_list`)

      if (l_list && (e.button === 1)) {
        App.load_prev_media(type)
      }
    })

    App.update_footer_toggle(type)
  }

  DOM.ev(DOM.el(`#footer_radio_container`), `click`, () => {
    App.show_radio()
  })

  DOM.ev(DOM.el(`#footer_radio_container`), `auxclick`, (e) => {
    if (e.button === 1) {
      App.radio_playstop()
    }
  })

  DOM.ev(DOM.el(`#footer_input_menu`), `auxclick`, (e) => {
    if (e.which === 2) {
      App.flop()
    }
  })
}

// Enabled footer expand
App.enable_footer_expand = () => {
  if (App.footer_expanded) {
    return
  }

  DOM.el(`#footer`).classList.add(`footer_expanded`)
  App.after_footer_expand_change()
}

// Disable footer expand
App.disable_footer_expand = () => {
  if (!App.footer_expanded) {
    return
  }

  DOM.el(`#footer`).classList.remove(`footer_expanded`)
  App.after_footer_expand_change()
}

// After footer expand change
App.after_footer_expand_change = () => {
  App.footer_expanded = !App.footer_expanded
  App.fix_frames()
}

// Check input expand
App.check_footer_expand = () => {
  if (!App.input_has_value()) {
    App.disable_footer_expand()
  }
}

// Update footer toggle
App.update_footer_toggle = (type) => {
  let val = App.room_state[`${type}_enabled`]
  let icon = DOM.el(`#footer_${type}_toggle use`)

  if (val) {
    icon.href.baseVal = `#icon_toggle-on`
  }
  else {
    icon.href.baseVal = `#icon_toggle-off`
  }
}

// Highlight the footer
// Highlight input
App.highlight_footer = () => {
  clearTimeout(App.highlight_footer_timeout)
  DOM.el(`#footer`).classList.add(`flash_highlight`)

  App.highlight_footer_timeout = setTimeout(() => {
    DOM.el(`#footer`).classList.remove(`flash_highlight`)
  }, App.highlight_footer_delay)
}