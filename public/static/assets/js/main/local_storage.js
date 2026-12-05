// Centralized function to get localStorage objects
App.get_local_storage = (ls_name) => {
  let obj = null

  // localStorage can throw (privacy modes, disabled storage) or hold corrupt data
  try {
    let item = localStorage.getItem(ls_name)

    if (item) {
      obj = JSON.parse(item)
    }
  }
  catch (err) {
    try {
      localStorage.removeItem(ls_name)
    }
    catch (err2) {
      // Storage not available
    }

    obj = null
  }

  return obj
}

// Centralized function to save localStorage objects
App.save_local_storage = (ls_name, obj, force = false) => {
  App.local_storage_to_save[ls_name] = obj

  if (force) {
    App.do_save_local_storage()
  }
  else {
    App.save_local_storage_debouncer.call()
  }
}

// Do the actual localStorage save
App.do_save_local_storage = () => {
  for (let ls_name in App.local_storage_to_save) {
    let obj = App.local_storage_to_save[ls_name]
    obj = JSON.stringify(obj)

    try {
      localStorage.setItem(ls_name, obj)
    }
    catch (err) {
      App.utilz.loginfo(`Could not save ${ls_name}: ${err}`)
    }
  }

  App.local_storage_to_save = {}
}