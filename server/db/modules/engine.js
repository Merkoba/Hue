const fs = require(`fs`)
const path = require(`path`)
let root_path = path.join(__dirname, `../../../`)

module.exports = (manager, stuff) => {
  // Write to a file
  function write_file(path) {
    // The object might have been removed (e.g. deleted room) while something still held it
    if (!manager.cache[path]) {
      return
    }

    clearTimeout(manager.cache[path].timeout)

    if (Date.now() - manager.cache[path].last_write > stuff.sconfig.db_write_file_timeout_limit) {
      do_write_file(path)
    }
    else {
      manager.cache[path].timeout = setTimeout(() => {
        do_write_file(path)
      }, stuff.sconfig.db_write_file_timeout)
    }
  }

  // Check object schema version
  function check_version(type, path, obj) {
    if (obj.version !== stuff.vars[`${type}_version`]) {
      manager.fill_defaults(type, obj)
      obj.version = stuff.vars[`${type}_version`]
      write_file(path, obj)
    }
  }

  // Do the write file operation
  function do_write_file(path) {
    let item = manager.cache[path]

    // The object might have been removed (e.g. deleted room)
    if (!item) {
      return
    }

    stuff.utilz.loginfo(`Writing: ${path.split(`/`).slice(-2).join(`/`)}`)
    clearTimeout(item.timeout)
    item.timeout = undefined
    item.last_write = Date.now()

    try {
      // Write to a temp file and rename so a crash can't leave a half written file
      // The dot prefix makes directory listings skip it
      let parsed = require(`path`).parse(path)
      let tmp_path = require(`path`).join(parsed.dir, `.${parsed.base}.tmp`)
      fs.writeFileSync(tmp_path, JSON.stringify(item.obj), `utf8`)
      fs.renameSync(tmp_path, path)
    }
    catch (err) {
      stuff.logger.log_error(err)

      // Try again later, otherwise the change only exists in memory until the next one
      // (pending timeouts are also written on shutdown)
      item.timeout = setTimeout(() => {
        do_write_file(path)
      }, stuff.sconfig.db_write_file_timeout_limit)
    }
  }

  // Check that a value matches the type of a schema item
  // typeof alone is not enough: null and arrays are 'object', NaN is 'number'
  function valid_type(item, value) {
    if (typeof value !== item.type) {
      return false
    }

    if (item.type === `object`) {
      if (value === null) {
        return false
      }

      if (Array.isArray(value) !== Array.isArray(item.default)) {
        return false
      }
    }

    if ((item.type === `number`) && !Number.isFinite(value)) {
      return false
    }

    return true
  }

  // Get a new id
  function get_id(type) {
    let ms = Date.now()
    let sec = parseInt(ms / 1000)
    let id = stuff.sconfig[`id_format_${type}`]

    id = id.replace(`[ms]`, ms)
    id = id.replace(`[sec]`, sec)
    id = id.replace(/\[n\]/g, () => stuff.utilz.random_int(0, 9))
    return id.replace(/\[c\]/g, () => stuff.utilz.get_random_string(1, false, true))
  }

  manager.cache = {}

  // Write all pending (debounced) changes to disk now
  // Used on shutdown so recent changes are not lost
  manager.flush_writes = () => {
    for (let path in manager.cache) {
      let item = manager.cache[path]

      if (item && item.timeout) {
        do_write_file(path)
      }
    }
  }

  // Add to memory cache
  manager.add_to_cache = (path, obj, proxy) => {
    if (manager.cache[path] === undefined) {
      manager.cache[path] = {timeout: undefined, last_write: 0, obj, proxy}
    }
  }

  // Remove from memory cache
  manager.remove_from_cache = (path, obj) => {
    if (manager.cache[path]) {
      clearTimeout(manager.cache[path].timeout)
    }

    delete manager.cache[path]
  }

  // Check if an id is safe to use as a file name
  // This prevents path traversal through ids like '../users/x'
  manager.valid_id = (id) => {
    return (typeof id === `string`) &&
      (id.length > 0) &&
      (id.length <= 200) &&
      /^[\w-]+$/.test(id)
  }

  // Check if path is in cache
  manager.path_in_cache = (path) => {
    return manager.cache[path] && manager.cache[path].obj
  }

  // Get the full dir path
  manager.get_dir_path = (type) => {
    return path.join(root_path, `${stuff.sconfig.db_store_path}/${type}`)
  }

  // Get the full file path
  manager.get_file_path = (type, file_name) => {
    if (!manager.valid_id(file_name)) {
      throw new Error(`Invalid file name`)
    }

    return path.join(root_path, `${stuff.sconfig.db_store_path}/${type}/${file_name}`)
  }

  // Make proxy object to handle property updates
  manager.make_proxy_object = (obj, path, type) => {
    let schema = stuff.vars[`${type}_schema`]()

    let handler = {
      get(target, property) {
        return target[property]
      },

      set(target, property, value) {
        if (Object.prototype.hasOwnProperty.call(schema, property)) {
          if (valid_type(schema[property], value)) {
            target[property] = value
            target.modified = Date.now()
            write_file(path)
          }
          else {
            stuff.logger.log_error(`DB Engine: '${property}' is the wrong type`)
          }
        }
        else {
          stuff.logger.log_error(`DB Engine: '${String(property)}' is not in the schema`)
        }

        // Always report success, returning nothing throws in strict mode code
        return true
      },
    }

    return new Proxy(obj, handler)
  }

  // Find one result
  manager.find_one = async (type, query) => {
    if (query[0] === `id`) {
      let path = manager.get_file_path(type, query[1])
      let obj = await check_file(type, path, query)

      if (obj) {
        return obj
      }

      throw new Error(`Nothing found`)
    }
    else {
      let files = await stuff.i.fsp.readdir(manager.get_dir_path(type))

      for (let file of files) {
        // Skip stray files (backups, editor files), get_file_path throws on them
        if (file.startsWith(`.`) || !manager.valid_id(file)) {
          continue
        }

        let path = manager.get_file_path(type, file)

        try {
          let obj = await check_file(type, path, query)

          if (obj) {
            return obj
          }
        }
        catch (err) {
          // Don't do anything
        }
      }
    }
  }

  // Find multiple results based on a list of ids
  manager.find_multiple = async (type, ids) => {
    let objs = []

    for (let id of ids) {
      try {
        let obj = await manager.find_one(type, [`id`, id])
        objs.push(obj)
      }
      catch (err) {
        // Handle error if needed
      }
    }

    return objs
  }

  // Files being read from disk right now
  let loading = {}

  // Read a file from disk and add it to the cache
  // Simultaneous requests for the same file share one read
  // Otherwise each one got its own copy of the object, and the changes
  // made to the copies that didn't reach the cache were lost
  function load_file(type, path) {
    if (!loading[path]) {
      loading[path] = (async () => {
        let text = await stuff.i.fsp.readFile(path, `utf8`)
        let original = JSON.parse(text)

        // It could have been inserted while reading
        if (!manager.path_in_cache(path)) {
          let proxy = manager.make_proxy_object(original, path, type)
          manager.add_to_cache(path, original, proxy)
          check_version(type, path, proxy)
        }

        return manager.cache[path].proxy
      })().finally(() => {
        delete loading[path]
      })
    }

    return loading[path]
  }

  // Check if the file matches
  async function check_file(type, path, query) {
    if (manager.path_in_cache(path)) {
      let proxy = manager.cache[path].proxy

      if (check_file_query(type, proxy, query)) {
        return proxy
      }

      throw new Error(`Nothing found`)
    }
    else {
      let proxy = await load_file(type, path)

      if (check_file_query(type, proxy, query)) {
        return proxy
      }

      throw new Error(`Nothing found`)
    }
  }

  // Check file using the query
  function check_file_query(type, original, query) {
    if (!query || (query.length !== 2) || !query[0] || (query[1] === undefined)) {
      return
    }

    let prop_1 = original[query[0]]
    let prop_2 = query[1]

    if ((type === `users`) && (query[0] === `username`)) {
      if ((typeof prop_1 !== `string`) || (typeof prop_2 !== `string`)) {
        return false
      }

      prop_1 = prop_1.toLowerCase()
      prop_2 = prop_2.toLowerCase()
    }

    return prop_1 === prop_2
  }

  // Insert a new file in the proper directory
  manager.insert_one = (type, original) => {
    if (!original.id) {
      // Make sure the generated id is not taken, an existing file would be overwritten
      for (let i = 0; i < 100; i++) {
        let id = get_id(type)
        let id_path = manager.get_file_path(type, id)

        if (!manager.path_in_cache(id_path) && !fs.existsSync(id_path)) {
          original.id = id
          break
        }
      }

      if (!original.id) {
        throw new Error(`Could not generate an id`)
      }
    }

    let path = manager.get_file_path(type, original.id)
    let proxy = manager.make_proxy_object(original, path, type)
    manager.add_to_cache(path, original, proxy)
    write_file(path)
    return proxy
  }

  // Fill unexisting keys with defaults
  // Also remove obsolete keys
  manager.fill_defaults = (type, obj) => {
    let schema = stuff.vars[`${type}_schema`]()

    // Fill defaults
    for (let key in schema) {
      let item = schema[key]

      if (item.skip) {
        continue
      }

      if (!valid_type(item, obj[key])) {
        obj[key] = item.default
      }
    }

    // Remove unused keys (careful)
    for (let key in obj) {
      if (schema[key] === undefined) {
        delete obj[key]
      }
    }
  }

  // Push an item to a list and keep at a proper size
  manager.push_item = async (type, id, list_name, item) => {
    let obj = await manager.find_one(type, [`id`, id])

    if (obj) {
      obj[list_name].push(item)

      if (obj[list_name].length > stuff.config[`max_${list_name}`]) {
        obj[list_name] = obj[list_name].slice(
          obj[list_name].length - stuff.config[`max_${list_name}`],
        )
      }

      // This is to trigger file write
      obj.modified = Date.now()
    }
  }
}