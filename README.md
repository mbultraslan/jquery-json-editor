# jQuery JSON Editor

A lightweight, dependency-free (except jQuery) JSON editor & viewer plugin. Two synced panes: raw text on the left, an editable tree on the right. Fully namespaced CSS (`jse-` prefix, isolated with `all: initial`) so it drops into any existing page — Bootstrap, legacy admin panels, whatever — without style collisions.

No build step. No framework. Two files.

![screenshot placeholder](docs/screenshot.png)

## Features

- **Live two-way sync** — type/paste raw JSON and the tree updates (debounced); edit the tree and the raw pane updates instantly
- **Inline tree editing** — click a value to edit it (with string/number/boolean/null type selector), click a key to rename it, hover a row for `+ add` / `×` delete
- **Format / Minify / Validate** — with parse errors reported including the line number
- **Expand / collapse all**, per-node toggle with item/key counts
- **Copy to clipboard** (with `execCommand` fallback for older browsers) and **download** as `.json`
- **Form-friendly** — the raw textarea gets a `name` attribute, so the JSON posts with a normal form submit; `validate()` lets you block submission of invalid JSON
- **Stats footer** — document size, node count, max depth
- **Isolated styling** — every rule scoped under `.jse-root`, every class prefixed `jse-`; your page's CSS can't leak in, the editor's CSS can't leak out
- **Multiple instances** per page, safe re-initialization, clean `destroy()`

## Install

Copy `json_editor.js` and `json_editor.css` into your assets and include them after jQuery:

```html
<script src="https://cdnjs.cloudflare.com/ajax/libs/jquery/3.7.1/jquery.min.js"></script>
<script src="assets/json_editor.js"></script>
<link rel="stylesheet" href="assets/json_editor.css">
```

Works with any jQuery ≥ 1.9 (uses only core APIs: delegated events, `.data()`, `.each()`).

## Usage

```html
<div id="json_editor"></div>
```

```js
$('#json_editor').initJsonEditor({
  "app": "json-editor",
  "version": 1.2,
  "active": true,
  "tags": ["viewer", "editor", "jquery"],
  "config": {
    "theme": "dark",
    "autosave": null,
    "limits": { "maxDepth": 32, "maxSizeKB": 5120 }
  }
}, 'my_field_name', 'My Title');
```

All three arguments are optional:

```js
$('#json_editor').initJsonEditor(json, name, title);
```

| Argument | Type | Default | Description |
|---|---|---|---|
| `json` | object \| array \| string | *(empty)* | Initial content. Accepts a JS object/array or a raw JSON string (e.g. straight from a server response or PHP `json_encode()`) |
| `name` | string | `"json_body"` | `name` attribute set on the internal textarea — this is what your server receives on form submit |
| `title` | string | `"JSON Editor"` | Toolbar title |

Calling `.initJsonEditor()` again on the same element destroys the old instance and re-initializes cleanly. It also works on a multi-element selector.

## Instance API

```js
var ed = $('#json_editor').data('jsonEditor');
```

| Method | Returns | Description |
|---|---|---|
| `ed.get()` | object \| undefined | Parsed document (`undefined` if invalid or empty) |
| `ed.getText()` | string | Raw textarea content |
| `ed.isValid()` | boolean | Result of the **last** parse (may lag typing by up to 350ms — use `validate()` at decision points) |
| `ed.validate()` | boolean | Re-parses the textarea **now** and returns validity |
| `ed.set(obj)` | — | Load a JS object/array |
| `ed.setText(str)` | — | Load a raw JSON string |
| `ed.destroy()` | — | Remove the editor and unbind all events |

## Validating before form submit

The editor's textarea submits like any form field, but the user's last keystrokes might be invalid JSON. Guard your form:

```js
$('#myForm').on('submit', function (e) {
  var ed = $('#json_editor').data('jsonEditor');
  if (!ed.validate()) {
    e.preventDefault();
    alert('The JSON is not valid — please fix it before saving.');
  }
});
```

Or generically, for any number of editors inside the form:

```js
$('#myForm').on('submit', function (e) {
  var ok = true;
  $(this).find('.jse-root').each(function () {
    var ed = $(this).parent().data('jsonEditor');
    if (ed && !ed.validate()) { ok = false; return false; }
  });
  if (!ok) e.preventDefault();
});
```

## Styling

The default height is `600px`, set on `.jse-root`. Override per page:

```css
#json_editor .jse-root { height: 400px; }
```

All colors are CSS custom properties on `.jse-root` (`--jse-bg`, `--jse-accent`, `--jse-string`, …) — retheme by overriding the variables:

```css
#json_editor .jse-root {
  --jse-bg: #ffffff;
  --jse-text: #1a1a1a;
  /* ... */
}
```

## Keyboard

- **Ctrl+Enter / Cmd+Enter** — format (only when focus is inside the editor)
- **Enter** — commit an inline edit; **Escape** — cancel it

## Browser support

Modern evergreen browsers. Clipboard uses the async Clipboard API with a `document.execCommand('copy')` fallback.

## License

[MIT](LICENSE)
