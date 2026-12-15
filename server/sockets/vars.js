module.exports = (App) => {
  App.vars = {}
  App.vars.root_path = App.i.path.join(__dirname, `../../`)
  App.vars.media_root = App.i.path.join(App.vars.root_path, App.sconfig.media_directory)
  App.vars.config_root = App.i.path.join(App.vars.root_path, `config`)
  App.vars.roles = [`admin`, `op`, `voice`]
  App.vars.media_types = [`image`, `tv`]
  App.i.redis_client_ready = false
  App.i.redis_client = App.i.redis.createClient()
  App.i.yaml = require(`yaml`)

  // Track the connection state, redis is only a cache so the app works without it
  App.i.redis_client.on(`ready`, () => {
    App.i.redis_client_ready = true
  })

  App.i.redis_client.on(`end`, () => {
    App.i.redis_client_ready = false
  })

  App.i.redis_client.on(`reconnecting`, () => {
    App.i.redis_client_ready = false
  })

  // Without an error listener a dropped connection would crash the process
  App.i.redis_client.on(`error`, (err) => {
    if (App.i.redis_client_ready) {
      App.utilz.loginfo(`Redis error: ${err.message}`)
    }

    App.i.redis_client_ready = false
  })

  App.i.redis_client.connect().catch(e => App.utilz.loginfo(e))

  App.vars.rooms = {}
  App.vars.user_rooms = {}
  App.vars.files = {}

  // Struct for file uploads
  App.vars.files_struct = {
    action: null,
    name: null,
    type: null,
    size: 0,
    data: [],
    slice: 0,
    date: null,
    updated: null,
    received: 0,
    extension: null,
    cancelled: false,
    spsize: 0,
    comment: ``,
  }

  App.vars.default_role = `voice`

  // Dont check if user has joined with these functions
  App.vars.dont_check_joined = [`join_room`]

  // Don't add spam on these functions
  // They add spam manually
  App.vars.dont_add_spam = [
    `slice_upload`,
  ]

  // Check if an ip address is private, loopback, link-local, etc
  App.vars.is_private_ip = (ip) => {
    let net = require(`net`)

    if (ip.startsWith(`::ffff:`)) {
      ip = ip.substring(7)
    }

    if (net.isIPv4(ip)) {
      let [a, b] = ip.split(`.`).map(x => parseInt(x))

      return (a === 0) || (a === 10) || (a === 127) ||
        ((a === 100) && (b >= 64) && (b <= 127)) ||
        ((a === 169) && (b === 254)) ||
        ((a === 172) && (b >= 16) && (b <= 31)) ||
        ((a === 192) && (b === 168)) ||
        ((a === 198) && ((b === 18) || (b === 19))) ||
        (a >= 224)
    }

    if (net.isIPv6(ip)) {
      let lower = ip.toLowerCase()

      return (lower === `::`) || (lower === `::1`) ||
        lower.startsWith(`fc`) || lower.startsWith(`fd`) ||
        lower.startsWith(`fe8`) || lower.startsWith(`fe9`) ||
        lower.startsWith(`fea`) || lower.startsWith(`feb`) ||
        lower.startsWith(`ff`)
    }

    return true
  }

  // DNS lookup that refuses private addresses
  // Used by the agents so it also applies to redirects and avoids DNS rebinding
  function safe_lookup(hostname, options, callback) {
    require(`dns`).lookup(hostname, options, (err, address, family) => {
      if (err) {
        return callback(err)
      }

      let list = Array.isArray(address) ? address : [{address, family}]

      for (let item of list) {
        if (App.vars.is_private_ip(item.address)) {
          return callback(new Error(`Blocked private address: ${hostname}`))
        }
      }

      callback(null, address, family)
    })
  }

  let http_agent = new (require(`http`).Agent)({lookup: safe_lookup})
  let https_agent = new (require(`https`).Agent)({lookup: safe_lookup})

  // Check that a url is allowed to be fetched
  // Returns an error message, or nothing if it's ok
  function check_fetch_url(url) {
    let parsed

    try {
      parsed = new URL(url)
    }
    catch (err) {
      return `Invalid URL`
    }

    if (![`http:`, `https:`].includes(parsed.protocol)) {
      return `Invalid protocol`
    }

    if (App.sconfig.allow_private_fetch !== true) {
      // Literal IPs skip DNS lookup so check them here
      let host = parsed.hostname.replace(/^\[|\]$/g, ``)

      if (require(`net`).isIP(host) && App.vars.is_private_ip(host)) {
        return `Blocked private address`
      }
    }
  }

  let max_fetch_redirects = 5

  // Redirects are followed manually so every hop gets checked
  // (a redirect to a literal private ip never reaches the dns lookup check)
  App.vars.fetch = async (url, args = {}) => {
    App.utilz.loginfo(`Fetching ${url} ...`)

    if (App.sconfig.allow_private_fetch !== true) {
      args.agent = (u) => u.protocol === `http:` ? http_agent : https_agent
    }

    args.headers = args.headers || {}
    args.headers[`user-agent`] = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.5735.90 Safari/537.36`
    args.redirect = `manual`

    for (let i = 0; i <= max_fetch_redirects; i++) {
      let error = check_fetch_url(url)

      if (error) {
        throw new Error(error)
      }

      let res = await App.i.fetch(url, args)

      if (![301, 302, 303, 307, 308].includes(res.status)) {
        return res
      }

      let location = res.headers.get(`location`)

      if (!location) {
        return res
      }

      // Resolve relative locations against the current url
      try {
        url = new URL(location, url).href
      }
      catch (err) {
        throw new Error(`Invalid URL`)
      }

      // Custom headers (like api keys) must not follow to another site
      let ua = args.headers[`user-agent`]
      args.headers = {"user-agent": ua}

      if ((res.status === 303) || ([301, 302].includes(res.status) && (args.method === `POST`))) {
        args.method = `GET`
        delete args.body
      }
    }

    throw new Error(`Too many redirects`)
  }

  App.vars.tv_link_types = [`youtube`, `twitch`, `video`]
  App.vars.exiting = false
  App.vars.limited_spam = 20
}