// Handle mouse events
App.start_mouse_events = () => {
  DOM.ev(document, `mousedown`, (e) => {
    App.text_was_selected = App.text_selected()
  })

  DOM.ev(document, `click`, (e) => {
    if (!e.target) {
      return
    }

    if (!e.target.closest) {
      return
    }

    if (e.target.closest(`.chat_area`)) {
      let message = e.target.closest(`.message`)

      if (message) {
        let id = DOM.dataset(message, `id`)
        let message_id = DOM.dataset(message, `message_id`)
        let username = DOM.dataset(message, `username`)
        let user_id = DOM.dataset(message, `user_id`)
        let type = DOM.dataset(message, `type`)
        let first = DOM.el(`.chat_content_container`, message)

        if (e.target.tagName === `A`) {
          App.show_link_clicked(message_id)
        }
        else if (e.target.classList.contains(`chat_username`)) {
          App.show_profile(username, user_id)
        }
        else if (e.target.classList.contains(`chat_profilepic`)) {
          if (e.altKey) {
            App.like_message(first, `like`)
            e.preventDefault()
          }
          else {
            App.show_profile(username, user_id)
          }
        }
        else if (e.target.closest(`.chat_quote_text`)) {
          // closest() so clicks on formatted (bold, etc) parts of the quote also work
          let quote = e.target.closest(`.chat_quote`)
          let id = DOM.dataset(quote, `quote_id`)
          let ans = App.get_message_by_id(id)

          if (ans) {
            let og = ans[0]
            let type = DOM.dataset(og, `type`)
            let id = DOM.dataset(og, `id`)

            if (type === `image_change`) {
              App.show_modal_image(id)
            }
            else if (type === `tv_change`) {
              App.open_url_menu_by_media_id(`tv`, id)
            }
            else {
              App.chat_search_by_id(id)
            }
          }
          else {
            App.chat_search_by_id(id)
          }
        }
        else if (e.target.classList.contains(`chat_quote_username`) ||
          e.target.classList.contains(`chat_quote_profilepic`)) {
          let quote = e.target.closest(`.chat_quote`)
          let username = DOM.dataset(quote, `quote_username`)
          let user_id = DOM.dataset(quote, `quote_user_id`)
          App.show_profile(username, user_id)
        }
        else if (e.target.classList.contains(`link_preview_image`)) {
          e.stopPropagation()
          App.view_image(e.target.src, username, user_id)
        }
        else if (e.target.classList.contains(`image_preview_image`)) {
          e.stopPropagation()
          let src = DOM.dataset(e.target, `image_preview_src_original`)
          App.view_image(src, username, user_id)
        }
        else if (e.target.classList.contains(`announcement_content`) || e.target.closest(`.brk`)) {
          if (e.altKey) {
            if (!App.text_was_selected) {
              App.like_message(e.target, `like`)
              e.preventDefault()
            }
          }
          else if (type === `image_change`) {
            App.show_modal_image(id)
          }
          else if (type === `tv_change`) {
            App.open_url_menu_by_media_id(`tv`, id)
          }
        }
        else if (e.target.closest(`.brk_profilepic`)) {
          App.show_profile(username, user_id)
        }
        else if (e.target.closest(`.like_container`)) {
          let el = e.target.closest(`.like_container`)
          let user_id = DOM.dataset(el, `user_id`)
          let username = DOM.dataset(el, `username`)
          App.show_profile(username, user_id)
        }
        else if (e.target.closest(`.chat_menu_button_container`)) {
          App.show_chat_context_menu(e.target.closest(`.chat_menu_button_container`))
        }
        else if (e.target.closest(`.chat_content_container`)) {
          if (e.altKey) {
            if (!App.text_was_selected) {
              App.like_message(e.target, `like`)
              e.preventDefault()
            }
          }
        }
      }
    }
    else if (e.target.closest(`.window_controls`)) {
      let el = e.target.closest(`.window_controls`)
      let filter = DOM.el(`.filter_input`, el)

      if (e.target.closest(`.window_filter_clear`)) {
        filter.value = ``
        App.do_modal_filter()
        filter.focus()
      }

      if (e.target.closest(`.window_filter_bottom`)) {
        App.scroll_modal_toggle()
      }
    }

    if (e.target.classList.contains(`whisper_link`)) {
      let container = e.target.closest(`.user_details`)
      let username = DOM.dataset(container, `username`)
      App.process_write_whisper(`${username} > ${e.target.dataset.whisper}`)
    }
  })

  DOM.ev(document, `selectionchange`, (e) => {
    let selection = window.getSelection()

    if (!selection || !selection.anchorNode) {
      return
    }

    let target = selection.anchorNode.parentElement

    if (!target) {
      return
    }

    let area = DOM.el(`#chat_area`)

    if (selection.toString()) {
      if (target.closest(`.message`)) {
        area.classList.add(`no_chat_menu`)
      }
    }
    else {
      area.classList.remove(`no_chat_menu`)
    }
  })

  DOM.ev(document, `contextmenu`, (e) => {
    if (!e.target) {
      return
    }

    if (!e.target.closest) {
      return
    }

    let message = e.target.closest(`.message`)

    if (message) {
      let message_id = DOM.dataset(message, `message_id`)

      if (e.target.tagName === `A`) {
        App.show_link_clicked(message_id)
        return
      }

      if (App.text_selected()) {
        return
      }

      let container = e.target.closest(`.chat_menu_button_main`)

      if (!container) {
        container = DOM.el(`.chat_menu_button_main`, message)
      }

      if (container) {
        let button = DOM.el(`.chat_menu_button_container`, container)

        if (button) {
          App.show_chat_context_menu(button, e.clientX, e.clientY)
          e.preventDefault()
        }
      }
    }
  })

  DOM.ev(document, `mousedown`, (e) => {
    if (e.button === 1) {
      if (e.target && (e.target.tagName === `A`)) {
        return
      }

      e.preventDefault()
    }
  })

  DOM.ev(document, `auxclick`, (e) => {
    if (!e.target) {
      return
    }

    if (e.button === 1) {
      if (e.target.tagName !== `A`) {
        e.preventDefault()
      }

      let message = e.target.closest(`.message`)

      if (message) {
        let username = DOM.dataset(message, `username`)
        let message_id = DOM.dataset(message, `message_id`)
        let mode = DOM.dataset(message, `mode`)
        let id = DOM.dataset(message, `id`)
        let like = e.target.closest(`.like_container`)
        let brk = e.target.closest(`.brk`)

        if ((mode === `announcement`) && !like) {
          if (brk) {
            let el = DOM.el(`.unit_text`, message)
            App.start_reply(el)
            return
          }

          let container = DOM.el(`.announcement_content`, message)

          if (container) {
            let ans = App.get_message_by_id(id)

            if (ans) {
              let media_source = DOM.dataset(ans[0], `media_source`)

              if (media_source) {
                App.goto_url(media_source, `tab`)
                return
              }
            }
          }
        }

        if (e.target.tagName === `A`) {
          App.show_link_clicked(message_id)
        }
        else if (e.target.classList.contains(`chat_username`)) {
          App.mention_user(username)
        }
        else if (e.target.classList.contains(`chat_profilepic`)) {
          let first = DOM.el(`.chat_content_container`, message)
          App.start_reply(first)
        }
        else if (like) {
          let user_id = DOM.dataset(like, `user_id`)

          if (user_id === App.user_id) {
            App.like_message(like, `unlike`)
          }
        }
        else if (e.target.closest(`.chat_content_container`)) {
          let el = DOM.el(`.unit_text`, e.target.closest(`.message_unit`))
          App.start_reply(el)
        }
      }
      else if (e.target.closest(`.window_controls`)) {
        if (e.target.closest(`.window_filter_bottom`)) {
          App.scroll_modal_to_top()
        }
      }
    }
  })
}

App.media_info_mouse = () => {
  let media = DOM.el(`#media`)

  DOM.ev(media, `click`, (e) => {
    let el = e.target.closest(`.media_info_profile`)

    if (el) {
      let user_id = DOM.dataset(el.closest(`.media_info_container`), `user_id`)
      App.show_profile(undefined, user_id)
      return
    }

    el = e.target.closest(`.media_info_menu`)

    if (el) {
      let c = el.closest(`.media_info_container`)
      let type = DOM.dataset(c, `type`)
      let id = DOM.dataset(c, `id`)
      App.open_url_menu_by_media_id(type, id)
    }
  })

  DOM.ev(media, `contextmenu`, (e) => {
    let c = e.target.closest(`.media_info_container`)

    if (c) {
      let id = DOM.dataset(c, `id`)
      let button = App.get_message_container_by_id(id)

      // The media message might not be in the chat anymore (e.g. trimmed or deleted)
      if (!button) {
        return
      }

      App.show_chat_context_menu(button, e.clientX, e.clientY)
      e.preventDefault()
    }
  })

  DOM.ev(media, `auxclick`, (e) => {
    if (e.button !== 1) {
      return
    }

    let el = e.target.closest(`.media_info_profile`)

    if (el) {
      if (e.button === 1) {
        let username = DOM.dataset(el.closest(`.media_info_container`), `username`)
        App.mention_user(username)
        return
      }
    }

    let c = e.target.closest(`.media_info_container`)
    let media_source = DOM.dataset(c, `media_source`)

    if (media_source) {
      App.goto_url(media_source, `tab`)
      return
    }
  })
}