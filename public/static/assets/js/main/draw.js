// Opens the draw image window
App.open_draw_image = (target) => {
  App.draw_image_target = target
  App.draw_image_end_stroke()
  App.set_draw_image_mode_input(`pencil`)
  App.set_draw_color_picker(false)
  App.msg_draw_image.show()
}

// Setups the draw image window
App.setup_draw_image = () => {
  let area = DOM.el(`#draw_image_area`)
  area.width = App.draw_image_width * App.draw_image_scale
  area.height = App.draw_image_height * App.draw_image_scale

  // Image data is read on every stroke and bucket fill
  App.draw_image_context = area.getContext(`2d`, {willReadFrequently: true})
  App.draw_image_context.scale(App.draw_image_scale, App.draw_image_scale)

  DOM.ev(area, `pointerdown`, (e) => {
    App.draw_image_pointerdown(e)
  })

  DOM.ev(area, `pointermove`, (e) => {
    App.draw_image_pointermove(e)
  })

  DOM.ev(area, `pointerleave`, () => {
    App.draw_image_hide_cursor()
  })

  for (let name of [`pointerup`, `pointercancel`, `lostpointercapture`]) {
    DOM.ev(area, name, (e) => {
      App.draw_image_pointerup(e)
    })
  }

  // In case the pointer could not be captured
  DOM.ev(window, `pointerup`, (e) => {
    App.draw_image_pointerup(e)
  })

  for (let mode of App.draw_image_modes) {
    DOM.ev(DOM.el(`#draw_image_mode_select_${mode}`), `click`, () => {
      App.set_draw_image_mode_input(mode)
    })
  }

  DOM.ev(DOM.el(`#draw_image_undo`), `click`, () => {
    App.draw_image_undo()
  })

  DOM.ev(DOM.el(`#draw_image_redo`), `click`, () => {
    App.draw_image_redo()
  })

  DOM.ev(DOM.el(`#draw_image_suggest`), `click`, () => {
    App.draw_suggest()
  })

  DOM.ev(DOM.el(`#draw_image_clear`), `click`, () => {
    App.show_confirm(`Clear drawing`, () => {
      App.clear_draw_image_state()
    })
  })

  DOM.ev(DOM.el(`#draw_image_load`), `click`, () => {
    App.draw_image_show_load()
  })

  DOM.ev(DOM.el(`#draw_image_save`), `click`, () => {
    App.draw_image_save()
  })

  DOM.ev(DOM.el(`#draw_image_upload`), `click`, () => {
    App.msg_draw_image.close()
    App.upload_draw_image()
  })

  DOM.ev(DOM.el(`#draw_image_color_picker`), `click`, () => {
    App.toggle_draw_color_picker()
  })

  DOM.ev(DOM.el(`#draw_image_recent_colors`), `click`, (e) => {
    let el = e.target.closest(`.draw_image_recent_color`)

    if (el) {
      App.draw_image_use_color(DOM.dataset(el, `color`))
    }
  })

  let file = DOM.el(`#draw_image_file`)

  DOM.ev(file, `change`, () => {
    if (file.files && file.files.length) {
      App.draw_image_load_file(file.files[0])
    }

    file.value = ``
  })

  // Images can be pasted while the window is open
  DOM.ev(document, `paste`, (e) => {
    if (!App.msg_draw_image.is_open() || !App.msg_draw_image.is_highest()) {
      return
    }

    if (!e.clipboardData) {
      return
    }

    for (let item of e.clipboardData.files) {
      if (item.type.startsWith(`image/`)) {
        App.draw_image_load_file(item)
        e.preventDefault()
        return
      }
    }
  })

  let select = ``

  for (let i = App.draw_image_pencil_size_step;
    i <= App.draw_image_max_pencil_size;
    i += App.draw_image_pencil_size_step) {
    select += `<option value="${i}">${i}</option>`
  }

  DOM.el(`#draw_image_pencil_size`).innerHTML = select
  App.draw_image_prepare_settings()
  App.clear_draw_image_state()
}

// Gets the position of a pointer event in drawing coordinates
// The canvas can be displayed at any size
App.draw_image_get_coords = (e) => {
  let rect = App.draw_image_context.canvas.getBoundingClientRect()

  if (!rect.width || !rect.height) {
    return [0, 0]
  }

  let x = (e.clientX - rect.left) * (App.draw_image_width / rect.width)
  let y = (e.clientY - rect.top) * (App.draw_image_height / rect.height)
  return [x, y]
}

// Checks if a mode draws strokes
App.draw_image_is_stroke_mode = (mode = App.draw_image_mode) => {
  return mode !== `bucket`
}

// When a pointer is pressed on the canvas
App.draw_image_pointerdown = (e) => {
  if ((e.button !== 0) || !e.isPrimary) {
    return
  }

  e.preventDefault()

  if (App.draw_image_busy || App.draw_image_active_stroke) {
    return
  }

  let [x, y] = App.draw_image_get_coords(e)

  if (App.draw_color_picker_on) {
    App.draw_color_picker(x, y)
    App.toggle_draw_color_picker()
    return
  }

  let mode = App.draw_image_mode

  if (mode === `bucket`) {
    let result = App.draw_image_bucket_fill(x, y)

    if (result) {
      App.draw_image_add_recent_color(App.draw_image_bucket_color)
      App.draw_image_clean_redo()
      App.draw_image_new_snapshot(result, true)
    }

    return
  }

  try {
    e.target.setPointerCapture(e.pointerId)
  }
  catch (err) {
    // Not critical
  }

  let color = App.draw_image_pencil_color

  if (mode === `eraser`) {
    color = App.draw_canvas_bg
  }
  else {
    App.draw_image_add_recent_color(color)
  }

  let pressure = (e.pointerType === `pen`) && (e.pressure > 0)

  App.draw_image_pointer_id = e.pointerId

  App.draw_image_start_stroke({
    type: mode,
    color,
    size: App.draw_image_pencil_size,
    pressure,
    points: [App.draw_image_make_point(x, y, e, pressure)],
  })
}

// When a pointer moves on the canvas
App.draw_image_pointermove = (e) => {
  App.draw_image_update_cursor(e)
  let stroke = App.draw_image_active_stroke

  if (!stroke || (e.pointerId !== App.draw_image_pointer_id)) {
    return
  }

  // The button might have been released somewhere else
  if ((e.pointerType === `mouse`) && !(e.buttons & 1)) {
    App.draw_image_end_stroke()
    return
  }

  let events = []

  if ((stroke.type === `pencil`) || (stroke.type === `eraser`)) {
    if (e.getCoalescedEvents) {
      events = e.getCoalescedEvents()
    }
  }

  if (!events.length) {
    events = [e]
  }

  for (let ev of events) {
    let [x, y] = App.draw_image_get_coords(ev)
    let point = App.draw_image_make_point(x, y, ev, stroke.pressure)

    if ((stroke.type === `pencil`) || (stroke.type === `eraser`)) {
      let last = stroke.points.at(-1)

      if ((last[0] !== x) || (last[1] !== y)) {
        stroke.points.push(point)
      }
    }
    else {
      // Shapes are defined by where they start and where they end
      stroke.points[1] = point
    }
  }

  App.draw_image_render_active_stroke()
}

// When a pointer is released
App.draw_image_pointerup = (e) => {
  if (e.pointerId === App.draw_image_pointer_id) {
    App.draw_image_end_stroke()
  }
}

// Creates a stroke point
App.draw_image_make_point = (x, y, e, pressure) => {
  if (pressure) {
    return [x, y, e.pressure || 0.5]
  }

  return [x, y]
}

// Starts a new stroke
// Strokes are the steps used by undo and redo
App.draw_image_start_stroke = (stroke) => {
  App.draw_image_clean_redo()
  let snapshot = App.draw_image_current_snapshot
  let num_points = 0

  for (let item of snapshot.strokes) {
    num_points += item.points.length
  }

  // Bake the strokes into a new snapshot once there are too many
  if (num_points >= App.draw_image_num_strokes_save) {
    App.draw_image_new_snapshot(App.draw_image_get_image_data(), false)
    snapshot = App.draw_image_current_snapshot
  }

  // The stroke gets drawn on top of this while it changes
  App.draw_image_stroke_base = App.draw_image_get_image_data()
  snapshot.strokes.push(stroke)
  snapshot.index = snapshot.strokes.length
  App.draw_image_active_stroke = stroke
  App.draw_image_render_active_stroke()
}

// Ends the active stroke
App.draw_image_end_stroke = () => {
  App.draw_image_active_stroke = undefined
  App.draw_image_stroke_base = undefined
  App.draw_image_pointer_id = undefined
}

// Draws the stroke that is being made
App.draw_image_render_active_stroke = () => {
  App.draw_image_context.putImageData(App.draw_image_stroke_base, 0, 0)
  App.draw_image_draw_stroke(App.draw_image_active_stroke)
}

// Draws a dot
App.draw_image_draw_dot = (point, size) => {
  let context = App.draw_image_context
  context.beginPath()
  context.arc(point[0], point[1], size / 2, 0, Math.PI * 2)
  context.fill()
}

// Gets the line width of a point that has pressure
App.draw_image_pressure_size = (size, point) => {
  return Math.max(1, size * (0.3 + point[2]))
}

// Draws a stroke on the canvas
App.draw_image_draw_stroke = (stroke) => {
  let context = App.draw_image_context
  let points = stroke.points
  let size = stroke.size

  if (!points.length) {
    return
  }

  let first = points[0]
  let last = points.at(-1)

  context.lineCap = `round`
  context.lineJoin = `round`
  context.strokeStyle = stroke.color
  context.fillStyle = stroke.color
  context.lineWidth = size

  let single = (points.length === 1) ||
    ((points.length === 2) && (first[0] === last[0]) && (first[1] === last[1]))

  if (single) {
    if (stroke.pressure) {
      size = App.draw_image_pressure_size(size, first)
    }

    App.draw_image_draw_dot(first, size)
    return
  }

  if (stroke.type === `line`) {
    context.beginPath()
    context.moveTo(first[0], first[1])
    context.lineTo(last[0], last[1])
    context.stroke()
    return
  }

  if (stroke.type === `rectangle`) {
    context.lineJoin = `miter`

    context.strokeRect(
      Math.min(first[0], last[0]),
      Math.min(first[1], last[1]),
      Math.abs(last[0] - first[0]),
      Math.abs(last[1] - first[1]),
    )

    return
  }

  if (stroke.type === `ellipse`) {
    context.beginPath()

    context.ellipse(
      (first[0] + last[0]) / 2,
      (first[1] + last[1]) / 2,
      Math.abs(last[0] - first[0]) / 2,
      Math.abs(last[1] - first[1]) / 2,
      0,
      0,
      Math.PI * 2,
    )

    context.stroke()
    return
  }

  // Freehand strokes are smoothed
  // by curving through the middle of every pair of points
  function mid(a, b) {
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  }

  if (stroke.pressure) {
    // The width changes, so every piece is its own path
    for (let i = 1; i < points.length; i++) {
      let from = i === 1 ? first : mid(points[i - 2], points[i - 1])
      let to = i === points.length - 1 ? last : mid(points[i - 1], points[i])

      context.lineWidth = App.draw_image_pressure_size(size, points[i])
      context.beginPath()
      context.moveTo(from[0], from[1])

      if (i === 1) {
        context.lineTo(to[0], to[1])
      }
      else {
        context.quadraticCurveTo(points[i - 1][0], points[i - 1][1], to[0], to[1])
      }

      context.stroke()
    }

    return
  }

  context.beginPath()
  context.moveTo(first[0], first[1])

  for (let i = 1; i < points.length - 1; i++) {
    let m = mid(points[i], points[i + 1])
    context.quadraticCurveTo(points[i][0], points[i][1], m[0], m[1])
  }

  context.lineTo(last[0], last[1])
  context.stroke()
}

// Sets the color for the pencil
App.set_pencil_color = (color, update = true) => {
  App.draw_image_pencil_color = color

  if (update) {
    DOM.el(`#draw_image_pencil_color`).value = color
  }
}

// Sets the color for the bucket fill
App.set_bucket_color = (color, update = true) => {
  App.draw_image_bucket_color = color

  if (update) {
    DOM.el(`#draw_image_bucket_color`).value = color
  }
}

// Sets the size of the pencil
App.set_draw_image_pencil_size = (size) => {
  let step = App.draw_image_pencil_size_step
  size = parseInt(size)

  if (Number.isNaN(size)) {
    size = App.draw_image_default_pencil_size
  }

  size = Math.min(Math.max(size, step), App.draw_image_max_pencil_size)
  App.draw_image_pencil_size = size
  DOM.el(`#draw_image_pencil_size`).value = size
  App.draw_image_hide_cursor()
}

// Uses a color in the current tool
App.draw_image_use_color = (color) => {
  if (App.draw_image_mode === `bucket`) {
    App.set_bucket_color(color)
    return
  }

  App.set_pencil_color(color)

  if (App.draw_image_mode === `eraser`) {
    App.set_draw_image_mode_input(`pencil`)
  }
}

// Remembers a color that was used
App.draw_image_add_recent_color = (color) => {
  if (!color) {
    return
  }

  color = color.toLowerCase()
  let colors = App.draw_image_recent_colors

  if (colors[0] === color) {
    return
  }

  colors = colors.filter(x => x !== color)
  colors.unshift(color)
  App.draw_image_recent_colors = colors.slice(0, App.draw_image_max_recent_colors)
  let container = DOM.el(`#draw_image_recent_colors`)
  container.innerHTML = ``

  for (let item of App.draw_image_recent_colors) {
    let el = DOM.create(`div`, `draw_image_recent_color action`)
    el.style.backgroundColor = item
    el.title = item
    DOM.dataset(el, `color`, item)
    container.append(el)
  }
}

// Prepares initial settings for the draw image window
App.draw_image_prepare_settings = () => {
  let pencil_color = DOM.el(`#draw_image_pencil_color`)

  DOM.ev(pencil_color, `click`, () => {
    if ([`bucket`, `eraser`].includes(App.draw_image_mode)) {
      App.set_draw_image_mode_input(`pencil`)
    }
  })

  DOM.ev(pencil_color, `input`, () => {
    App.set_pencil_color(pencil_color.value, false)
  })

  let bucket_color = DOM.el(`#draw_image_bucket_color`)

  DOM.ev(bucket_color, `click`, () => {
    App.set_draw_image_mode_input(`bucket`)
  })

  DOM.ev(bucket_color, `input`, () => {
    App.set_bucket_color(bucket_color.value, false)
  })

  let pencil_size = DOM.el(`#draw_image_pencil_size`)

  DOM.ev(pencil_size, `change`, () => {
    App.set_draw_image_pencil_size(pencil_size.value)
  })

  if (App.draw_image_pencil_color) {
    pencil_color.value = App.draw_image_pencil_color
  }

  if (App.draw_image_bucket_color) {
    bucket_color.value = App.draw_image_bucket_color
  }
}

// Sets the input mode (the tool that is used)
// Changes the appearance of the widgets to reflect this
App.set_draw_image_mode_input = (m) => {
  if (!App.draw_image_modes.includes(m)) {
    return
  }

  for (let mode of App.draw_image_modes) {
    let el = DOM.el(`#draw_image_mode_select_${mode}`)

    if (mode === m) {
      el.classList.add(`buttonbox_active`)
    }
    else {
      el.classList.remove(`buttonbox_active`)
    }
  }

  App.draw_image_mode = m
  App.draw_image_hide_cursor()
}

// Shows a circle with the size of the pencil where the pointer is
App.draw_image_update_cursor = (e) => {
  let visible = (e.pointerType !== `touch`) &&
    !App.draw_color_picker_on &&
    App.draw_image_is_stroke_mode()

  if (!visible) {
    App.draw_image_hide_cursor()
    return
  }

  let cursor = DOM.el(`#draw_image_cursor`)
  let rect = App.draw_image_context.canvas.getBoundingClientRect()
  let size = App.draw_image_pencil_size * (rect.width / App.draw_image_width)

  cursor.style.width = `${size}px`
  cursor.style.height = `${size}px`
  cursor.style.left = `${e.clientX - rect.left}px`
  cursor.style.top = `${e.clientY - rect.top}px`
  cursor.classList.remove(`hidden`)
}

// Hides the pencil size circle
App.draw_image_hide_cursor = () => {
  DOM.el(`#draw_image_cursor`).classList.add(`hidden`)
}

// Creates a new snapshot level and makes it the current one
// Snapshots are saved drawing states
// These are used as points to go back or forward,
// and strokes are drawn on top of them
// Instead of having a huge single set of drawing operations
// 'action' means that reaching the snapshot is an undo step itself,
// like a bucket fill. Else it's just the strokes of the level below baked
App.draw_image_new_snapshot = (data, action) => {
  let level = 0

  if (App.draw_image_current_snapshot) {
    level = App.draw_image_current_snapshot.level + 1
  }

  let snapshot = {
    level,
    data,
    action,
    strokes: [],
    index: 0,
  }

  App.draw_image_snapshots[level] = snapshot
  App.draw_image_current_snapshot = snapshot

  let levels = Object.keys(App.draw_image_snapshots).map(x => parseInt(x))
  levels.sort((a, b) => a - b)

  // Forget the oldest levels
  while (levels.length > App.draw_image_max_levels) {
    delete App.draw_image_snapshots[levels.shift()]
  }

  App.draw_image_manage_memory()
}

// Snapshots hold a full raw image, which uses a lot of memory
// Only the ones close to the current level are kept like that
// The rest are kept as compressed images, and get decoded when needed
App.draw_image_manage_memory = () => {
  let current = App.draw_image_current_snapshot.level

  for (let key in App.draw_image_snapshots) {
    let snapshot = App.draw_image_snapshots[key]
    let far = Math.abs(snapshot.level - current) > App.draw_image_keep_levels

    if (far) {
      if (snapshot.blob) {
        snapshot.data = undefined
      }
      else if (snapshot.data && !snapshot.encoding && !snapshot.encode_failed) {
        snapshot.encoding = true

        App.draw_image_encode(snapshot.data).then((blob) => {
          snapshot.encoding = false
          snapshot.blob = blob
          App.draw_image_manage_memory()
        }).catch(() => {
          snapshot.encoding = false
          snapshot.encode_failed = true
        })
      }
    }
    else if (!snapshot.data && snapshot.blob && !snapshot.decoding) {
      snapshot.decoding = true

      App.draw_image_decode(snapshot.blob).then((data) => {
        snapshot.decoding = false

        if (!snapshot.data) {
          snapshot.data = data
        }

        App.draw_image_manage_memory()
      }).catch(() => {
        snapshot.decoding = false
      })
    }
  }
}

// Turns image data into a compressed blob
App.draw_image_encode = (data) => {
  return new Promise((resolve, reject) => {
    let canvas = document.createElement(`canvas`)
    canvas.width = data.width
    canvas.height = data.height
    canvas.getContext(`2d`).putImageData(data, 0, 0)

    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob)
      }
      else {
        reject(new Error(`Encode failed`))
      }
    }, `image/png`)
  })
}

// Turns a compressed blob into image data
App.draw_image_decode = async (blob) => {
  let bitmap = await createImageBitmap(blob)
  let canvas = document.createElement(`canvas`)
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  let context = canvas.getContext(`2d`, {willReadFrequently: true})
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  return context.getImageData(0, 0, canvas.width, canvas.height)
}

// Makes a snapshot the current one
// Its image might need to be decoded first
App.draw_image_switch_snapshot = (snapshot, callback) => {
  function done() {
    App.draw_image_current_snapshot = snapshot
    callback()
    App.draw_image_manage_memory()
  }

  if (snapshot.data) {
    done()
    return
  }

  if (!snapshot.blob) {
    return
  }

  let generation = App.draw_image_generation
  App.draw_image_busy = true

  App.draw_image_decode(snapshot.blob).then((data) => {
    if (generation !== App.draw_image_generation) {
      return
    }

    App.draw_image_busy = false
    snapshot.data = data
    done()
  }).catch(() => {
    if (generation === App.draw_image_generation) {
      App.draw_image_busy = false
    }
  })
}

// Clears the draw image
// Resets the snapshot level to 0
App.clear_draw_image_state = () => {
  let context = App.draw_image_context
  App.draw_canvas_bg = App.colorlib.get_random_hex()

  // Ignore pending async operations
  App.draw_image_generation += 1
  App.draw_image_busy = false
  App.draw_image_end_stroke()

  context.fillStyle = App.draw_canvas_bg
  context.fillRect(0, 0, context.canvas.width, context.canvas.height)

  App.set_pencil_color(App.colorlib.get_lighter_or_darker(App.draw_canvas_bg, 0.6))
  App.set_bucket_color(App.random_bucket_color())
  App.set_draw_image_mode_input(`pencil`)
  App.set_draw_image_pencil_size(App.draw_image_default_pencil_size)

  App.draw_image_snapshots = {}
  App.draw_image_current_snapshot = undefined
  App.draw_image_new_snapshot(App.draw_image_get_image_data(), true)
  App.draw_suggested = ``
}

// Redraws the draw image using the current snapshot
App.redraw_draw_image = () => {
  let snapshot = App.draw_image_current_snapshot

  if (!snapshot.data) {
    return
  }

  App.draw_image_context.putImageData(snapshot.data, 0, 0)

  for (let i = 0; i < snapshot.index; i++) {
    App.draw_image_draw_stroke(snapshot.strokes[i])
  }
}

// Removes any redo steps above
// Makes current state the latest state
App.draw_image_clean_redo = () => {
  let snapshot = App.draw_image_current_snapshot
  snapshot.strokes = snapshot.strokes.slice(0, snapshot.index)

  for (let key in App.draw_image_snapshots) {
    if (App.draw_image_snapshots[key].level > snapshot.level) {
      delete App.draw_image_snapshots[key]
    }
  }
}

// Gets image data from the canvas
App.draw_image_get_image_data = () => {
  let context = App.draw_image_context
  let w = context.canvas.width
  let h = context.canvas.height
  return context.getImageData(0, 0, w, h)
}

// Turns the canvas drawing into a Blob and sends it to the server as an image upload
App.upload_draw_image = (canvas = `#draw_image_area`, type = `drawing`, name = `drawing`) => {
  DOM.el(canvas).toBlob(
    (blob) => {
      // toBlob gives null for empty or too large canvases
      if (!blob) {
        App.checkmsg(`The image could not be created`)
        return
      }

      blob.name = name + `.png`

      if (App.draw_image_target === `image`) {
        App.show_image_upload_comment(blob, type)
      }
      else if (App.draw_image_target === `profilepic`) {
        App.profilepic_selected(blob, type)
      }
      else if (App.draw_image_target === `background`) {
        App.background_selected(blob)
      }
    },
    `image/png`,
    App.config.image_blob_quality,
  )
}

// Saves the drawing as a file
App.draw_image_save = () => {
  App.draw_image_context.canvas.toBlob((blob) => {
    if (!blob) {
      App.checkmsg(`The image could not be created`)
      return
    }

    let url = URL.createObjectURL(blob)
    let link = document.createElement(`a`)
    link.href = url
    link.download = `${App.draw_suggested || `drawing`}.png`
    document.body.append(link)
    link.click()
    link.remove()

    setTimeout(() => {
      URL.revokeObjectURL(url)
    }, 10 * 1000)
  }, `image/png`)
}

// Checks if undo or redo can be used right now
App.draw_image_can_step = () => {
  return !App.draw_image_busy && !App.draw_image_active_stroke
}

// Performs an undo in the draw image
App.draw_image_undo = () => {
  if (!App.draw_image_can_step()) {
    return
  }

  let snapshot = App.draw_image_current_snapshot

  if (snapshot.index > 0) {
    snapshot.index -= 1
    App.redraw_draw_image()
    return
  }

  let below = App.draw_image_snapshots[snapshot.level - 1]

  if (!below) {
    return
  }

  App.draw_image_switch_snapshot(below, () => {
    below.index = below.strokes.length

    if (snapshot.action) {
      App.redraw_draw_image()
    }
    else {
      // Both levels look the same at this point
      App.draw_image_undo()
    }
  })
}

// Performs a redo in the draw image
App.draw_image_redo = () => {
  if (!App.draw_image_can_step()) {
    return
  }

  let snapshot = App.draw_image_current_snapshot

  if (snapshot.index < snapshot.strokes.length) {
    snapshot.index += 1
    App.redraw_draw_image()
    return
  }

  let above = App.draw_image_snapshots[snapshot.level + 1]

  if (!above) {
    return
  }

  App.draw_image_switch_snapshot(above, () => {
    above.index = 0

    if (above.action) {
      App.redraw_draw_image()
    }
    else {
      // Both levels look the same at this point
      App.draw_image_redo()
    }
  })
}

// Turns drawing coordinates into a valid [row, column] canvas node
App.draw_image_get_node = (x, y) => {
  let canvas = App.draw_image_context.canvas
  let scale = App.draw_image_scale
  let row = Math.min(Math.max(Math.floor(y * scale), 0), canvas.height - 1)
  let col = Math.min(Math.max(Math.floor(x * scale), 0), canvas.width - 1)
  return [row, col]
}

// Performs the draw image bucket fill algorithm
// Returns the new image data, or nothing if no pixel changed
App.draw_image_bucket_fill = (x, y) => {
  let context = App.draw_image_context
  let w = context.canvas.width
  let h = context.canvas.height
  let image_data = App.draw_image_get_image_data()
  let data = image_data.data
  let node = App.draw_image_get_node(x, y)
  let rgb = App.colorlib.hex_to_rgb_array(App.draw_image_bucket_color)

  if (!rgb) {
    return
  }

  let start = (node[0] * w) + node[1]
  let [r, g, b] = rgb
  let tr = data[start * 4]
  let tg = data[(start * 4) + 1]
  let tb = data[(start * 4) + 2]
  let ta = data[(start * 4) + 3]

  // Same threshold as colorlib.get_rgba_distance(a, b) <= tolerance
  let max_sum = (App.draw_image_bucket_tolerance ** 2) * 512

  // Visited nodes are tracked separately so the fill always ends,
  // even when the new color is within the tolerance of the target color
  let visited = new Uint8Array(w * h)
  let stack = [start]
  let changed = false
  visited[start] = 1

  function check(pos) {
    if (visited[pos]) {
      return
    }

    let i = pos * 4
    let dr = data[i] - tr
    let dg = data[i + 1] - tg
    let db = data[i + 2] - tb
    let da = data[i + 3] - ta

    if (((dr * dr) + (dg * dg) + (db * db) + (da * da)) <= max_sum) {
      visited[pos] = 1
      stack.push(pos)
    }
  }

  while (stack.length) {
    let pos = stack.pop()
    let i = pos * 4

    if (
      (data[i] !== r) || (data[i + 1] !== g) ||
      (data[i + 2] !== b) || (data[i + 3] !== 255)
    ) {
      data[i] = r
      data[i + 1] = g
      data[i + 2] = b
      data[i + 3] = 255
      changed = true
    }

    let col = pos % w

    if (col > 0) {
      check(pos - 1)
    }

    if (col < w - 1) {
      check(pos + 1)
    }

    if (pos >= w) {
      check(pos - w)
    }

    if (pos < w * (h - 1)) {
      check(pos + w)
    }
  }

  if (!changed) {
    return
  }

  context.putImageData(image_data, 0, 0)
  return image_data
}

// Pick the color under the cursor
App.draw_color_picker = (x, y) => {
  let node = App.draw_image_get_node(x, y)
  let data = App.draw_image_context.getImageData(node[1], node[0], 1, 1).data
  let hex = App.colorlib.rgb_to_hex([data[0], data[1], data[2]])
  App.draw_image_use_color(hex)
}

// Toggle draw color picker
App.toggle_draw_color_picker = () => {
  App.set_draw_color_picker(!App.draw_color_picker_on)
}

// Set draw color picker
App.set_draw_color_picker = (what) => {
  App.draw_color_picker_on = what

  if (App.draw_color_picker_on) {
    DOM.el(`#draw_image_color_picker`).classList.add(`buttonbox_active`)
  }
  else {
    DOM.el(`#draw_image_color_picker`).classList.remove(`buttonbox_active`)
  }

  App.draw_image_hide_cursor()
}

// Shows the options to load an image into the drawing
App.draw_image_show_load = () => {
  let room_image = `Room Image`
  let file = `File`
  let source = App.loaded_image && App.loaded_image.source

  if (!source) {
    DOM.el(`#draw_image_file`).click()
    return
  }

  App.show_item_picker(`Load Image`, [room_image, file], (item) => {
    if (item === room_image) {
      App.draw_image_load_image(source)
    }
    else if (item === file) {
      DOM.el(`#draw_image_file`).click()
    }
  })
}

// Loads an image file into the drawing
App.draw_image_load_file = (file) => {
  App.draw_image_load_image(URL.createObjectURL(file), true)
}

// Draws an image on top of the drawing, as big as it fits
// This is an undo step
App.draw_image_load_image = (src, revoke = false) => {
  let img = new Image()
  let generation = App.draw_image_generation

  function clean() {
    if (revoke) {
      URL.revokeObjectURL(src)
    }
  }

  // Without this the canvas could not be read or uploaded anymore
  // Images from sites that don't allow this fail to load
  if (!src.startsWith(`blob:`) && !src.startsWith(`data:`)) {
    img.crossOrigin = `anonymous`
  }

  DOM.ev(img, `load`, () => {
    let w = img.naturalWidth
    let h = img.naturalHeight

    if (!w || !h) {
      clean()
      App.checkmsg(`The image could not be loaded`)
      return
    }

    if ((generation !== App.draw_image_generation) || !App.draw_image_can_step()) {
      clean()
      return
    }

    let scale = Math.min(App.draw_image_width / w, App.draw_image_height / h)
    let width = w * scale
    let height = h * scale
    let x = (App.draw_image_width - width) / 2
    let y = (App.draw_image_height - height) / 2

    App.draw_image_context.drawImage(img, x, y, width, height)
    clean()
    App.draw_image_clean_redo()
    App.draw_image_new_snapshot(App.draw_image_get_image_data(), true)
  })

  DOM.ev(img, `error`, () => {
    clean()
    App.checkmsg(`The image could not be loaded`)
  })

  img.src = src
}

// Changes the pencil size by a number of steps
App.draw_image_step_pencil_size = (steps) => {
  let size = App.draw_image_pencil_size + (steps * App.draw_image_pencil_size_step)
  App.set_draw_image_pencil_size(size)
}

// Keyboard shortcuts of the draw image window
// Returns true if the key was used
App.draw_image_keydown = (e) => {
  if (e.ctrlKey || e.metaKey) {
    if (e.code === `KeyZ`) {
      if (e.shiftKey) {
        App.draw_image_redo()
      }
      else {
        App.draw_image_undo()
      }

      return true
    }

    if (e.code === `KeyY`) {
      App.draw_image_redo()
      return true
    }

    if (e.code === `KeyS`) {
      App.draw_image_save()
      return true
    }

    return false
  }

  if (e.altKey) {
    return false
  }

  let mode = App.draw_image_shortcuts[e.code]

  if (mode) {
    App.set_draw_image_mode_input(mode)
    return true
  }

  if (e.code === `KeyI`) {
    App.toggle_draw_color_picker()
    return true
  }

  if (e.code === `BracketLeft`) {
    App.draw_image_step_pencil_size(-1)
    return true
  }

  if (e.code === `BracketRight`) {
    App.draw_image_step_pencil_size(1)
    return true
  }

  return false
}

// Suggest a random animal to draw
App.draw_suggest = () => {
  let animal = App.words.random_animal()
  App.show_info(`Try drawing this: ${animal}`)
  App.draw_suggested = animal
}

App.random_bucket_color = () => {
  let bucket_color

  if (App.draw_canvas_bg) {
    for (let i = 0; i < 10; i++) {
      bucket_color = App.colorlib.get_random_hex()

      if (bucket_color !== App.draw_canvas_bg) {
        return bucket_color
      }
    }

    return bucket_color
  }

  return App.colorlib.get_random_hex()
}
