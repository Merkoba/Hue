module.exports = (manager, stuff) => {
  // Finds a user with the given query
  manager.get_user = async (query) => {
    try {
      return await manager.find_one(`users`, query)
    }
    catch (err) {
      return false
    }
  }

  // Finds users with the given ids
  manager.get_users = async (ids) => {
    try {
      return await manager.find_multiple(`users`, ids)
    }
    catch (err) {
      return []
    }
  }

  // Usernames currently being created (lowercase)
  // Prevents two simultaneous registrations of the same name
  let pending_usernames = new Set()

  // Creates a user
  manager.create_user = async (info) => {
    let lower = info.username.toLowerCase()

    if (pending_usernames.has(lower)) {
      throw new Error(`Username already exists`)
    }

    pending_usernames.add(lower)

    try {
      if (await manager.get_user([`username`, info.username])) {
        throw new Error(`Username already exists`)
      }

      let hash = await stuff.i.bcrypt.hash(info.password, stuff.sconfig.encryption_cost)

      // Hashing takes a while, the name could have been taken by a rename meanwhile
      if (await manager.get_user([`username`, info.username])) {
        throw new Error(`Username already exists`)
      }

      let user = {
        username: info.username,
        password: hash,
        password_date: Date.now(),
        registration_date: Date.now(),
      }

      manager.fill_defaults(`users`, user)
      user.version = stuff.vars.users_version
      return manager.insert_one(`users`, user)
    }
    catch (err) {
      stuff.logger.log_error(err)
      throw err
    }
    finally {
      pending_usernames.delete(lower)
    }
  }

  // Changes the username
  manager.change_username = async (id, current_username, new_username) => {
    if (stuff.vars.reserved_usernames.includes(new_username.toLowerCase())) {
      return false
    }

    if (current_username === new_username) {
      return false
    }

    // The name is being registered (or taken by another rename) right now
    let lower = new_username.toLowerCase()

    if (pending_usernames.has(lower)) {
      return false
    }

    // Reserve it during the checks below, two renames to the same name
    // at the same time would both pass them
    pending_usernames.add(lower)

    try {
      let user = await manager.get_user([`id`, id], {username: 1})

      if (!user) {
        return false
      }

      let dup = await manager.get_user([`username`, new_username])

      // Allow case-only changes of the user's own name
      if (dup && (dup.id !== user.id)) {
        return false
      }

      user.username = new_username
      return true
    }
    catch (err) {
      stuff.logger.log_error(err)
      throw err
    }
    finally {
      pending_usernames.delete(lower)
    }
  }

  // Dedicated function to change user password
  manager.change_user_password = async (id, password) => {
    try {
      let hash = await stuff.i.bcrypt.hash(password, stuff.sconfig.encryption_cost)
      let user = await manager.get_user([`id`, id])

      if (!user) {
        throw new Error(`User not found`)
      }

      user.password = hash
      user.password_date = Date.now()
      return `ok`
    }
    catch (err) {
      stuff.logger.log_error(err)
      throw err
    }
  }

  // Hash compared against when the username doesn't exist
  let dummy_hash

  // Checks if a user with a given username and password matches the stored password
  // This uses bcrypt to compare with the encrypted password version
  manager.check_password = async (username, password) => {
    try {
      let user = await manager.get_user([`username`, username])

      if (!user) {
        // Do the same work as a real check, otherwise the response time
        // reveals which usernames exist
        if (!dummy_hash) {
          dummy_hash = await stuff.i.bcrypt.hash(`dummy`, stuff.sconfig.encryption_cost)
        }

        await stuff.i.bcrypt.compare(password, dummy_hash)
        return {user: null, valid: false}
      }

      let valid = await stuff.i.bcrypt.compare(password, user.password)
      return {user, valid}
    }
    catch (err) {
      stuff.logger.log_error(err)
      throw err
    }
  }
}