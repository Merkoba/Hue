/* eslint-disable no-console */

module.exports = (db_manager, config, sconfig, utilz) => {
  const fs = require(`fs`)
  const path = require(`path`)
  const ejs = require(`ejs`)
  const jwt = require(`jsonwebtoken`)
  const express = require(`express`)
  const fetch = require(`node-fetch`)

  let router = express.Router()
  let view_check_delay = 5000
  let config_mtime = 0
  let view_mtime = ``

  // Object used to pass arguments
  const view = {}

  build_view()
  start_view_check()

  function build_view() {
    for (let key of Object.keys(view)) {
      delete view[key]
    }

    // Hold all public config here
    view.config = config

    // Other variables used to init session
    view.vars = {}

    // This holds the templates html to pass to the body compilation
    let templates_html = ``

    // Get the template file names
    let template_files = fs.readdirSync(
      path.join(__dirname, `../views/main/templates`),
    )

    // Get all the templates html
    for (let file of template_files) {
      if (!file.endsWith(`.ejs`)) {
        continue
      }

      let template_path = path.join(
        __dirname,
        `../views/main/templates/${file}`,
      )

      templates_html += ejs.compile(fs.readFileSync(template_path, `utf8`), {
        filename: template_path,
      })()
    }

    // Compile svg files

    let svg_path = path.join(__dirname, `../views/main/svg`)
    let svg_files = fs.readdirSync(svg_path)

    // Get all the svg html

    let svg_templates = `<div id='svg_templates' class='hidden'>`

    for (let file of svg_files) {
      let h = fs.readFileSync(path.join(svg_path, file), `utf8`).trim()
      let name = `icon_${file.replace(`.svg`, ``)}`
      h = h.replace(`<svg`, `<svg id="${name}" fill="currentColor"`)
      svg_templates += `\n${h}\n`
    }

    svg_templates += `</div>`

    // Create the main body template

    let body_html_path = path.join(__dirname, `../views/main/body.ejs`)

    let compiled_body_html_template = ejs.compile(
      fs.readFileSync(body_html_path, `utf8`), {
        filename: body_html_path,
      },
    )

    view.body_html = compiled_body_html_template({
      templates: templates_html,
      svg: svg_templates,
    })

    // Reserved usernames
    // These can't be used on registration
    view.reserved_usernames = [
      `admin`,
      sconfig.system_username,
    ].map((x) => x.toLowerCase())

    // Banned passwords
    // These can't be used on registration
    view.banned_passwords = [
      `pass`,
      `password`,
    ]

    view.imports = {}

    function import_string(ext, what, manual = []) {
      let files = [...manual]

      walkdir(path.join(__dirname, `../../public/static/assets/${ext}/${what}`), (file) => {
        if (!file.endsWith(`.${ext}`)) {
          return
        }

        let name = file.split(`/`).pop()

        if (files.includes(name)) {
          return
        }

        files.push(name)
      })

      let str = ``

      for (let name of files) {
        if (ext === `js`) {
          str += `<script src="/static/assets/${ext}/${what}/${name}"></script>\n`
        }
        else if (ext === `css`) {
          str += `<link rel="stylesheet" type="text/css" href="/static/assets/${ext}/${what}/${name}">\n`
        }
      }

      view.imports[`${ext}_${what}`] = str.trim()
    }

    if (sconfig.bundle_js_libs) {
      view.imports.js_libs = `<script src="/static/assets/js/build/libs.bundle.js"></script>`
    }
    else {
      import_string(`js`, `libs`)
    }

    if (sconfig.bundle_js_main) {
      view.imports.js_main = `<script src="/static/assets/js/build/main.bundle.js"></script>`
    }
    else {
      import_string(`js`, `main`, [`init.js`])
    }

    if (sconfig.bundle_css_libs) {
      view.imports.css_libs = `<link rel="stylesheet" type="text/css" href="/static/assets/css/build/libs.bundle.css">`
    }
    else {
      import_string(`css`, `libs`)
    }

    view_mtime = get_view_mtime()
    config_mtime = config.mtime
    utilz.loginfo(`View built`)
  }

  function walkdir(dir, callback) {
    for (let f of fs.readdirSync(dir)) {
      let dirPath = path.join(dir, f)
      let isDirectory = fs.statSync(dirPath).isDirectory()
      isDirectory ?
        walkdir(dirPath, callback) : callback(path.join(dir, f))
    }
  }

  function get_view_mtime() {
    let mtime = ``

    walkdir(path.join(__dirname, `../views/main`), (file) => {
      mtime += fs.statSync(file).mtime.toString()
    })

    return mtime
  }

  function start_view_check() {
    setInterval(() => {
      // A template saved with a syntax error must not crash the running server
      // The previous view stays in place until the files are fixed
      let backup = {...view}

      try {
        if ((get_view_mtime() !== view_mtime) || (config.mtime !== config_mtime)) {
          build_view()
        }
      }
      catch (err) {
        console.error(`View rebuild failed: ${err.message}`)

        for (let key of Object.keys(view)) {
          delete view[key]
        }

        Object.assign(view, backup)

        // Don't retry until something changes again
        try {
          view_mtime = get_view_mtime()
          config_mtime = config.mtime
        }
        catch (err2) {
          // Try again on the next check
        }
      }
    }, view_check_delay)
  }

  // Get a query/body value as a string
  function str(value) {
    return typeof value === `string` ? value : ``
  }

  // Only allow local redirects (prevents open redirects like //evil.com)
  function safe_redirect_path(url) {
    url = str(url)

    if (!url.startsWith(`/`) || url.startsWith(`//`) || url.startsWith(`/\\`)) {
      return `/`
    }

    if (url.startsWith(`/login`)) {
      return `/`
    }

    return url
  }

  // End a request that has invalid input
  function bad_request(res) {
    res.status(400).send(`Bad Request`)
  }

  // Checks if a URL length exceeds the limits
  function check_url(req, res, next) {
    if (req.originalUrl.length > config.max_url_length) {
      return res.status(414).send(`URI Too Long`)
    }

    if (req.params.id !== undefined) {
      let id = req.params.id.substr(0, sconfig.max_room_id_length)

      if (id === config.main_room_id) {
        res.redirect(`/`)
        return
      }
    }

    next()
  }

  // Checks if the user is logged in
  // If they're logged in they receive a jwt token
  // If not, they're redirected to the login page
  async function require_login(req, res, next) {
    let fromurl = encodeURIComponent(req.originalUrl)

    if (req.session.user_id === undefined) {
      res.redirect(`/login?fromurl=${fromurl}`)
    }
    else {
      try {
        let user = await db_manager.get_user([`id`, req.session.user_id], {password_date: 1})

        if (!user || (req.session.password_date !== user.password_date)) {
          req.session.destroy(() => {})
          res.redirect(`/login?fromurl=${fromurl}`)
        }
        else {
          req.jwt_token = await make_token(req.session.user_id)
          next()
        }
      }
      catch (err) {
        console.error(err)
        next(err)
      }
    }
  }

  // Create a short lived token used to join rooms through the socket
  // 'exp' is in seconds, jwt_expiration is in milliseconds
  function make_token(user_id) {
    return new Promise((resolve, reject) => {
      jwt.sign(
        {
          exp: Math.floor((Date.now() + sconfig.jwt_expiration) / 1000),
          data: {id: user_id},
        },
        sconfig.jwt_secret,
        (err, token) => {
          if (err) {
            reject(err)
          }
          else {
            resolve(token)
          }
        },
      )
    })
  }

  // Get a fresh token to (re)connect to the socket
  router.get(`/api/token`, async (req, res, next) => {
    res.setHeader(`Cache-Control`, `no-store`)

    try {
      if (req.session.user_id === undefined) {
        return res.status(401).json({error: `not_logged_in`})
      }

      let user = await db_manager.get_user([`id`, req.session.user_id])

      if (!user || (req.session.password_date !== user.password_date)) {
        req.session.destroy(() => {})
        return res.status(401).json({error: `not_logged_in`})
      }

      let token = await make_token(req.session.user_id)
      res.json({token, user_id: req.session.user_id})
    }
    catch (err) {
      console.error(err)
      res.status(500).json({error: `server_error`})
    }
  })

  // Login GET
  router.get(`/login`, check_url, (req, res, next) => {
    let c = {}
    c.vars = {}
    c.vars.fromurl = str(req.query.fromurl)
    c.vars.form_username = str(req.query.form_username)
    c.vars.message = str(req.query.message)
    c.vars.max_max_username_length = config.max_max_username_length
    c.vars.max_max_password_length = config.max_max_password_length
    c.vars.login_title = sconfig.login_title
    c.vars.recaptcha_enabled = sconfig.recaptcha_enabled
    c.vars.default_title = config.default_title

    if (sconfig.recaptcha_enabled) {
      c.vars.recaptcha_key = sconfig.recaptcha_key
    }

    res.render(`login`, c)
  })

  // Login POST
  router.post(`/login`, (req, res, next) => {
    let username = req.body.username
    let password = req.body.password

    if ((typeof username !== `string`) || (typeof password !== `string`)) {
      return bad_request(res)
    }

    if ((username.length === 0) || (username.length > config.max_max_username_length)) {
      return bad_request(res)
    }

    if (
      (password.length === 0) ||
      (password.length > config.max_max_password_length)
    ) {
      return bad_request(res)
    }

    if (sconfig.recaptcha_enabled) {
      check_captcha(req, res, () => {
        do_login(req, res, next)
      })
    }
    else {
      do_login(req, res, next)
    }
  })

  // Do the login check
  async function do_login(req, res, next) {
    let username = req.body.username
    let password = req.body.password
    let fromurl = safe_redirect_path(req.body.fromurl)

    try {
      let ans = await db_manager.check_password(username, password, {password_date: true})

      if (ans.valid) {
        // Regenerate the session to prevent session fixation
        req.session.regenerate((err) => {
          if (err) {
            return next(err)
          }

          req.session.user_id = ans.user.id
          req.session.password_date = ans.user.password_date
          res.redirect(fromurl)
        })
      }
      else {
        req.session.destroy(() => {})
        let m = encodeURIComponent(`Wrong username or password`)
        let form_username = encodeURIComponent(username)
        let from = encodeURIComponent(fromurl)

        // Keep fromurl so the user still goes to the right room after retrying
        res.redirect(`/login?message=${m}&form_username=${form_username}&fromurl=${from}`)
      }
    }
    catch (err) {
      console.error(err)
      next(err)
    }
  }

  // Register GET
  router.get(`/register`, check_url, (req, res, next) => {
    let c = {}

    c.vars = {}

    c.vars.message = str(req.query.message)
    c.vars.max_username_length = config.max_username_length
    c.vars.min_password_length = config.min_password_length
    c.vars.max_password_length = config.max_password_length
    c.vars.register_title = sconfig.register_title
    c.vars.recaptcha_enabled = sconfig.recaptcha_enabled
    c.vars.form_username = str(req.query.form_username)
    c.vars.use_register_code = sconfig.use_register_code
    c.vars.default_title = config.default_title

    if (sconfig.recaptcha_enabled) {
      c.vars.recaptcha_key = sconfig.recaptcha_key
    }

    res.render(`register`, c)
  })

  // Register POST
  router.post(`/register`, (req, res, next) => {
    if (sconfig.recaptcha_enabled) {
      check_captcha(req, res, () => {
        do_register(req, res, next)
      })
    }
    else {
      do_register(req, res, next)
    }
  })

  // Check captcha and run a callback
  async function check_captcha(req, res, callback) {
    let captcha_res = req.body[`g-recaptcha-response`]

    // req.ip respects the 'trust proxy' setting
    let remote_ip = req.ip

    if ((typeof captcha_res !== `string`) || !captcha_res) {
      let m = encodeURIComponent(`There was a problem verifying you're not a robot`)
      return res.redirect(`/message?message=${m}`)
    }

    console.info(`Fetching Recaptcha...`)

    try {
      let body = new URLSearchParams({
        secret: sconfig.recaptcha_secret_key,
        response: captcha_res,
        remoteip: remote_ip || ``,
      }).toString()

      let ans = await fetch(`https://www.google.com/recaptcha/api/siteverify`, {
        method: `POST`,
        body,
        headers: {
          "Content-Type": `application/x-www-form-urlencoded; charset=utf-8`,
        },
      })

      let json = await ans.json()

      if (json.success) {
        callback()
      }
      else {
        let m = encodeURIComponent(`There was a problem verifying you're not a robot`)
        res.redirect(`/message?message=${m}`)
      }
    }
    catch (err) {
      let m = encodeURIComponent(`There was a problem verifying you're not a robot`)
      res.redirect(`/message?message=${m}`)
      console.error(err)
    }
  }

  // Helper function
  function already_exists(res, username) {
    register_error(res, username, `Username already exists`)
  }

  // Back to the register form with a message (for errors the form can't check itself)
  function register_error(res, username, message) {
    let m = encodeURIComponent(message)
    let form_username = encodeURIComponent(username)

    res.redirect(
      `/register?message=${m}&form_username=${form_username}`,
    )
  }

  // One-time codes being used by a registration in progress
  let codes_in_use = new Set()

  function get_codes_path() {
    return path.join(__dirname, `../../config/codes.json`)
  }

  // Remove a one-time code from the codes file
  function consume_code(code) {
    try {
      let codes_path = get_codes_path()
      let codes = JSON.parse(fs.readFileSync(codes_path, `utf8`))

      if (Array.isArray(codes)) {
        fs.writeFileSync(codes_path, JSON.stringify(codes.filter((x) => x !== code)), `utf8`)
      }
    }
    catch (err) {
      console.error(err)
    }
  }

  // Complete registration
  async function do_register(req, res, next) {
    if ((typeof req.body.username !== `string`) || (typeof req.body.password !== `string`)) {
      return bad_request(res)
    }

    let username = req.body.username.trim()
    let password = req.body.password.trim()
    let code = str(req.body.code)
    let ok = false

    let uname = username.toLowerCase()

    if (view.reserved_usernames.includes(uname)) {
      already_exists(res, username)
      return
    }

    if ((username.length === 0) || (username.length > config.max_username_length)) {
      return bad_request(res)
    }

    if (username !== utilz.clean_username(username)) {
      return bad_request(res)
    }

    if (
      (password.length === 0) ||
      (password.length < config.min_password_length) ||
      (password.length > config.max_password_length)
    ) {
      return bad_request(res)
    }

    let passw = password.toLowerCase()

    // Avoid cases like admin:admin
    if (uname === passw) {
      return register_error(res, username, `The password can't be the same as the username`)
    }

    if (view.banned_passwords.includes(passw)) {
      return register_error(res, username, `That password is not allowed`)
    }

    if (sconfig.use_register_code) {
      if (code && (code === sconfig.register_code)) {
        ok = true
      }
    }
    else {
      ok = true
    }

    // A one-time code is only removed once the account is created
    // Otherwise a failed attempt (like a taken username) would waste it
    let one_time_code = ``

    if (!ok) {
      let codes_path = get_codes_path()

      if (fs.existsSync(codes_path)) {
        try {
          let codes = JSON.parse(fs.readFileSync(codes_path, `utf8`))

          if (code && Array.isArray(codes) && codes.includes(code) && !codes_in_use.has(code)) {
            ok = true
            one_time_code = code
          }
        }
        catch (err) {
          console.error(err)
          return bad_request(res)
        }
      }
    }

    if (!ok) {
      return register_error(res, username, `Invalid registration code`)
    }

    // Reserve the code so simultaneous registrations can't share it
    if (one_time_code) {
      codes_in_use.add(one_time_code)
    }

    try {
      let user = await db_manager.get_user([`username`, username], {username: 1})

      if (!user) {
        await db_manager.create_user({username, password})

        if (one_time_code) {
          consume_code(one_time_code)
        }

        res.redirect(`/login`)
      }
      else {
        already_exists(res, username)
      }
    }
    catch (err) {
      if (err && (err.message === `Username already exists`)) {
        return already_exists(res, username)
      }

      console.error(err)
      next(err)
    }
    finally {
      if (one_time_code) {
        codes_in_use.delete(one_time_code)
      }
    }
  }

  // Shows a page with a message
  router.get(`/message`, check_url, (req, res, next) => {
    let c = {}
    c.vars = {}
    c.vars.message2 = str(req.query.message)
    res.render(`message`, c)
  })

  // Logs out the user
  router.get(`/logout`, (req, res, next) => {
    req.session.destroy(() => {})
    res.redirect(`/login`)
  })

  // Enter root
  // Render the main page
  // A new object is used per request so concurrent requests don't share vars
  function render_main(req, res, room_id) {
    let c = {...view}

    c.vars = {
      room_id,
      user_id: req.session.user_id,
      jwt_token: req.jwt_token,
      default_title: config.default_title,
    }

    res.render(`main/main`, c)
  }

  router.get(`/`, [check_url, require_login], (req, res, next) => {
    render_main(req, res, config.main_room_id)
  })

  // Enter a room
  router.get(`/:id(\\w+)`, [check_url, require_login], (
    req,
    res,
    next,
  ) => {
    render_main(req, res, req.params.id.substr(0, sconfig.max_room_id_length))
  })

  return router
}