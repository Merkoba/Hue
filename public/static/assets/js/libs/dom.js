// DOM v2.0.0
const DOM = {}
// Element data is kept in a WeakMap so it's freed when elements are garbage collected
DOM.dataset_map = new WeakMap()

// Select a single element
DOM.el = (query, root = document) => {
  if (typeof root === `string`) {
    root = DOM.el(root)
  }

  return root.querySelector(query)
}

// Select an array of elements
DOM.els = (query, root = document) => {
  if (typeof root === `string`) {
    root = DOM.el(root)
  }

  return Array.from(root.querySelectorAll(query))
}

// Select a single element or self
DOM.el_or_self = (query, root = document) => {
  root = DOM.element(root)
  let el = root.querySelector(query)

  if (!el) {
    if (root.classList.contains(DOM.clean_dot(query))) {
      el = root
    }
  }

  return el
}

// Select an array of elements or self
DOM.els_or_self = (query, root = document) => {
  root = DOM.element(root)
  let els = Array.from(root.querySelectorAll(query))

  if (els.length === 0) {
    if (root.classList.contains(DOM.clean_dot(query))) {
      els = [root]
    }
  }

  return els
}

// Clone element
DOM.clone = (el) => {
  el = DOM.element(el)
  let clone = el.cloneNode(true)

  // Clones share the data of the original elements (same as before the WeakMap)
  let originals = [el, ...el.querySelectorAll(`*`)]
  let clones = [clone, ...clone.querySelectorAll(`*`)]

  for (let i = 0; i < originals.length; i++) {
    let obj = DOM.dataset_map.get(originals[i])

    if (obj && clones[i]) {
      DOM.dataset_map.set(clones[i], obj)
    }
  }

  return clone
}

// Clone element children
DOM.clone_children = (el) => {
  el = DOM.element(el)
  let children = Array.from(el.children)
  let items = []

  for (let c of children) {
    items.push(DOM.clone(c))
  }

  return items
}

// Data set manager
DOM.dataset = (el, value, setvalue) => {
  el = DOM.element(el)

  if (!el) {
    return
  }

  let obj = DOM.dataset_map.get(el)

  if (!obj) {
    obj = {}
    DOM.dataset_map.set(el, obj)
  }

  if (setvalue !== undefined) {
    obj[value] = setvalue
  }
  else {
    return obj[value]
  }
}

// Create an html element
DOM.create = (type, classes = ``, id = ``) => {
  let el = document.createElement(type)

  if (classes) {
    let classlist = classes.split(` `).filter(x => x !== ``)

    for (let cls of classlist) {
      el.classList.add(cls)
    }
  }

  if (id) {
    el.id = id
  }

  return el
}

// Add an event listener
DOM.ev = (el, event, callback, extra) => {
  el = DOM.element(el)
  el.addEventListener(event, callback, extra)
}

// Add multiple event listeners
DOM.evs = (el, events, callback, extra) => {
  el = DOM.element(el)

  for (let event of events) {
    el.addEventListener(event, callback, extra)
  }
}

// Get item index
DOM.index = (el) => {
  el = DOM.element(el)
  return Array.from(el.parentNode.children).indexOf(el)
}

// Check if it contains any of these classes
DOM.class = (el, classes) => {
  el = DOM.element(el)

  for (let cls of classes) {
    if (el.classList.contains(DOM.clean_dot(cls))) {
      return true
    }
  }

  return false
}

// Check if it contains any of these queries up the hierarchy
DOM.parent = (el, queries) => {
  el = DOM.element(el)

  for (let query of queries) {
    let parent = el.closest(query)

    if (parent) {
      return parent
    }
  }

  return undefined
}

// Remove dot from classes
DOM.clean_dot = (query) => {
  return query.replace(`.`, ``)
}

// Show an element
DOM.show = (el, num = 1) => {
  el = DOM.element(el)
  el.classList.remove(DOM.hidden(num))
}

// Hide an element
DOM.hide = (el, num = 1) => {
  el = DOM.element(el)
  el.classList.add(DOM.hidden(num))
}

// Get hidden class
DOM.hidden = (num = 1) => {
  let cls = `hidden`

  if (num > 1) {
    cls += `_${num}`
  }

  return cls
}

// Check if an element is hidden
DOM.is_hidden = (el, num = 1) => {
  return el.classList.contains(DOM.hidden(num))
}

// Resolve the element
DOM.element = (el) => {
  if (typeof el === `string`) {
    return DOM.el(el)
  }

  return el
}