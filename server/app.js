module.exports = (db_manager, config, sconfig, utilz) => {
  const express = require(`express`)
  const session = require(`express-session`)
  const path = require(`path`)
  const routes = require(`./routes/index`)(db_manager, config, sconfig, utilz)
  const rateLimit = require(`express-rate-limit`)
  const RedisStore = require(`connect-redis`)(session)
  const redis = require(`redis`)

  let redisClient = redis.createClient({legacyMode: true})

  // Without an error listener a dropped redis connection would crash the process
  redisClient.on(`error`, (err) => {
    utilz.loginfo(`Session redis error: ${err.message}`)
  })

  // eslint-disable-next-line no-console
  redisClient.connect().catch(console.error)

  let app = express()
  app.set(`trust proxy`, 1)
  app.disable(`x-powered-by`)

  // Basic security headers
  app.use((req, res, next) => {
    res.setHeader(`X-Content-Type-Options`, `nosniff`)
    res.setHeader(`X-Frame-Options`, `SAMEORIGIN`)
    res.setHeader(`Referrer-Policy`, `strict-origin-when-cross-origin`)
    next()
  })

  // Limit to x reqs per y mins
  let limiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    max: 50,
  })

  // Apply the limiter to these routes
  app.use(`/change_password/`, limiter)
  app.use(`/login/`, limiter)
  app.use(`/register/`, limiter)
  app.get(`/`, limiter)
  app.get(`/:id(\\w+)`, limiter)

  app.set(`views`, path.join(__dirname, `views`))
  app.set(`view engine`, `ejs`)

  app.use(express.json())
  app.use(express.urlencoded({extended: false}))
  app.use(express.static(path.join(__dirname, `../public`)))

  utilz.loginfo(`ENV: ${app.get(`env`)}`)

  if ((app.get(`env`) === `production`) && sconfig.https_enabled) {
    app.set(`trust proxy`, 1)
  }

  app.use(
    session({
      store: new RedisStore({client: redisClient}),
      saveUninitialized: false,
      secret: sconfig.session_secret,
      resave: false,
      cookie: {
        maxAge: sconfig.session_cookie_max_age,
        httpOnly: true,
        sameSite: `lax`,
        // Secure when the request came through https (uses the trust proxy setting)
        secure: `auto`,
      },
    }),
  )

  // app.use(session(sess))
  app.use(`/`, routes)

  app.use((req, res, next) => {
    let err = new Error(`Not Found`)
    err.status = 404
    next(err)
  })

  /* global process */
  // Express defaults to 'development' when NODE_ENV is not set
  // Stack traces are only shown when development was asked for explicitly
  if (process.env.NODE_ENV === `development`) {
    app.use((err, req, res, next) => {
      res.status(err.status || 500)

      res.render(`error`, {
        message: err.message,
        error: err,
      })
    })
  }

  app.use((err, req, res, next) => {
    res.status(err.status || 500)

    res.render(`error`, {
      message: err.message,
      error: {},
    })
  })

  return app
}