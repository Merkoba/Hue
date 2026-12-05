module.exports = (App) => {
  // Checks if link data is available on Redis or tries to fetch metadata
  App.handler.process_message_links = async (message) => {
    let urls = App.utilz.get_urls(message)

    if (urls.length !== 1) {
      return {}
    }

    let url = urls[0]

    if (url.includes(`\``) || url.includes(`'`) || url.includes(`*`)) {
      return {}
    }

    let reply = await App.handler.get_cached_link(url)

    if (reply && Object.keys(reply).length) {
      if (Date.now() - parseInt(reply.date) <= App.sconfig.redis_max_link_age) {
        return {
          title: reply.title || ``,
          description: reply.description || ``,
          image: reply.image || ``,
          url: reply.url || url,
        }
      }
    }

    return await App.handler.get_link_metadata(url)
  }

  // Get cached link data from redis
  // Uses a short timeout so a slow or reconnecting redis can't stall chat messages
  App.handler.get_cached_link = async (url) => {
    if (!App.i.redis_client_ready) {
      return
    }

    try {
      let timeout = new Promise((resolve) => setTimeout(resolve, 1000))
      return await Promise.race([App.i.redis_client.HGETALL(`hue_link_${url}`), timeout])
    }
    catch (err) {
      return
    }
  }

  // Tries to fetch a site's metadata
  App.handler.get_link_metadata = async (url, callback) => {
    let response = {
      title: ``,
      description: ``,
      image: ``,
      url,
    }

    if (!App.sconfig.fetch_links) {
      return response
    }

    if (!App.utilz.is_url(url)) {
      return response
    }

    if ((url === `http://localhost`) || (url === `https://localhost`)) {
      return response
    }

    let extension = App.utilz.get_extension(url).toLowerCase()

    if (extension) {
      if ((extension !== `html`) && (extension !== `php`)) {
        return response
      }
    }

    try {
      // Check if YouTube URL
      let yt = [`https://www.youtube.com`, `https://youtu.be`]

      if (yt.some((x) => url.includes(x))) {
        let id = App.utilz.get_youtube_id(url)

        if (id) {
          let st
          let pid

          if (id[0] === `video`) {
            st = `videos`
            pid = id[1]
          }
          else if (id[0] === `list`) {
            st = `playlists`
            pid = id[1][0]
          }
          else {
            return response
          }

          let res = await App.vars.fetch(
            `https://www.googleapis.com/youtube/v3/${st}?id=${pid}&fields=items(snippet(title,channelTitle,description,thumbnails))&part=snippet&key=${App.sconfig.youtube_api_key}`,
          )

          res = await res.json()

          if ((res.items !== undefined) && (res.items.length > 0)) {
            let title = res.items[0].snippet.title
            let description = res.items[0].snippet.description
            let uploader = res.items[0].snippet.channelTitle
            let thumbnail = res.items[0].snippet.thumbnails.default.url

            response.title = `${title} (${uploader})`
            response.description = description
            response.image = thumbnail

            App.finish_metadata(response)
            return response
          }
        }
      }

      // Do normal URL
      // Limit the body size so huge responses can't exhaust memory
      let res = await App.vars.fetch(url, {
        timeout: App.sconfig.link_fetch_timeout,
        size: 5 * 1024 * 1024,
      })

      // Error pages (404, 500, etc) shouldn't become previews, and aren't cached
      if (!res.ok) {
        App.finish_metadata(response, false)
        return response
      }

      let content_type = res.headers.get(`content-type`) || ``

      if (content_type && !content_type.includes(`html`)) {
        App.finish_metadata(response)
        return response
      }

      let body = await res.text()

      let $ = App.i.cheerio.load(body)

      if ($(`title`).length > 0) {
        response.title = App.utilz.single_space($(`title`).eq(0).text() || ``)
      }
      else if ($(`meta[property="og:title"]`).length > 0) {
        response.title = App.utilz.single_space($(`meta[property="og:title"]`).eq(0).attr(`content`) || ``)
      }

      response.description =
        App.utilz.single_space($(`meta[property="og:description"]`).eq(0).attr(`content`) || ``)

      response.image = $(`meta[property="og:image"]`).eq(0).attr(`content`) || ``

      if (response.image.length > App.sconfig.link_max_image_length) {
        response.image = ``
      }

      if (response.image) {
        // Resolve relative image urls against the page (handles /x, //x, and x)
        try {
          let image_url = new URL(response.image, res.url || url)

          if ([`http:`, `https:`].includes(image_url.protocol)) {
            response.image = image_url.href
          }
          else {
            response.image = ``
          }
        }
        catch (err) {
          response.image = ``
        }
      }

      App.finish_metadata(response)
    }
    catch (err) {
      // Don't cache failures (timeouts, network errors), they might work next time
      App.finish_metadata(response, false)
    }

    return response
  }

  App.finish_metadata = (response, cache = true) => {
    let title_add_dots = response.title.length > App.sconfig.link_max_title_length

    if (title_add_dots) {
      response.title = response.title.substring(0, App.sconfig.link_max_title_length)
        .trim() + `...`
    }

    let description_add_dots = response.description.length > App.sconfig.link_max_description_length

    if (description_add_dots) {
      response.description = response.description
        .substring(0, App.sconfig.link_max_description_length)
        .trim() + `...`
    }

    if (cache && App.i.redis_client_ready) {
      let obj = {
        title: response.title,
        description: response.description,
        image: response.image,
        url: response.url,
        date: Date.now(),
      }

      App.i.redis_client.HSET(`hue_link_${response.url}`, obj).catch(() => {
        // Redis is only a cache
      })
    }
  }
}