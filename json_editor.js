/**
 * json_editor.js
 * ---------------------------------------------------------------
 * jQuery plugin: JSON editor / viewer.
 *
 * Usage:
 *   <div id="json_editor"></div>
 *
 *   $('#json_editor').initJsonEditor(jsonObjectOrString, name, title);
 *     - jsonObjectOrString : object/array, or a JSON string (optional)
 *     - name               : name attribute for the textarea, used on form
 *                            submit (optional, default "json_body")
 *     - title              : toolbar title (optional, default "JSON Editor")
 *
 * Instance API (after init):
 *   var ed = $('#json_editor').data('jsonEditor');
 *   ed.get()          -> parsed object (undefined if invalid/empty)
 *   ed.getText()      -> raw textarea content (string)
 *   ed.isValid()      -> boolean
 *   ed.set(obj)       -> load a JS object/array
 *   ed.setText(str)   -> load a raw JSON string
 *   ed.destroy()      -> remove the editor and unbind everything
 *   ed.validate()     -> re-parse the textarea now and return true/false
 *                        (use before form submit — isValid() may be stale
 *                        due to the 350ms input debounce)
 *
 * Calling .initJsonEditor() again on the same element re-initializes it.
 * Requires: jQuery, json_editor.css
 * ---------------------------------------------------------------
 */
(function ($) {
    'use strict';

    var MARKUP =
        '<div class="jse-root">' +
        '  <div class="jse-toolbar">' +
        '    <span class="jse-title"></span>' +
        '    <span class="jse-btn jse-btn--primary" data-jse="format" title="Ctrl+Enter">Format</span>' +
        '    <span class="jse-btn" data-jse="minify">Minify</span>' +
        '    <span class="jse-btn" data-jse="validate">Validate</span>' +
        '    <span class="jse-sep"></span>' +
        '    <span class="jse-btn" data-jse="expand">Expand all</span>' +
        '    <span class="jse-btn" data-jse="collapse">Collapse all</span>' +
        '    <span class="jse-sep"></span>' +
        '    <span class="jse-sep"></span>' +
        '    <span class="jse-btn" data-jse="copy">Copy</span>' +
        '    <span class="jse-btn" data-jse="download">Download</span>' +
        '    <span class="jse-btn" data-jse="clear">Clear</span>' +
        '    <span class="jse-status"></span>' +
        '  </div>' +
        '  <div class="jse-main">' +
        '    <div class="jse-pane">' +
        '      <div class="jse-pane-head">Raw JSON <span class="jse-hint">paste or type \u2014 tree updates as you go</span></div>' +
        '      <textarea class="jse-raw" spellcheck="false" placeholder=\'{"paste":"your JSON here"}\'></textarea>' +
        '    </div>' +
        '    <div class="jse-pane">' +
        '      <div class="jse-pane-head">Tree <span class="jse-hint">click a key or value to edit \u00b7 hover a row for + / \u00d7</span></div>' +
        '      <div class="jse-tree"></div>' +
        '    </div>' +
        '  </div>' +
        '  <div class="jse-footer">' +
        '    <span class="jse-stat-size">0 B</span>' +
        '    <span class="jse-stat-nodes">0 nodes</span>' +
        '    <span class="jse-stat-depth">depth 0</span>' +
        '  </div>' +
        '</div>';

    var EMPTY_HTML = '<div class="jse-empty">Nothing to show yet. Paste JSON on the left.</div>';

    function JsonEditor($host, initialJson, name, title) {
        this.$host = $host;
        this.data = undefined;
        this.hasDoc = false;
        this.debounceTimer = null;
        this.suppressInput = false;

        $host.empty().append(MARKUP);
        this.$root   = $host.children('.jse-root');
        this.$raw    = this.$root.find('.jse-raw');
        this.$tree   = this.$root.find('.jse-tree');
        this.$status = this.$root.find('.jse-status');
        this.$root.find('.jse-title').text(title || 'JSON Editor');
        this.$raw.attr('name', name || 'json_body');
        this.$tree.html(EMPTY_HTML);

        this._bind();

        if (initialJson !== undefined && initialJson !== null) {
            if (typeof initialJson === 'string') this.setText(initialJson);
            else this.set(initialJson);
        }
    }

    /* ---------------- public API ---------------- */

    JsonEditor.prototype.get = function () {
        return this.hasDoc ? this.data : undefined;
    };

    JsonEditor.prototype.getText = function () {
        return this.$raw.val();
    };

    JsonEditor.prototype.isValid = function () {
        return this.hasDoc;
    };

    JsonEditor.prototype.set = function (obj) {
        this.data = obj;
        this.hasDoc = true;
        this._writeRaw();
        this._renderTree();
        this._setStatus('\u2713 valid JSON', true);
    };

    JsonEditor.prototype.setText = function (text) {
        this.$raw.val(text);
        this._parseRaw();
    };

    JsonEditor.prototype.destroy = function () {
        this.$root.off();
        this.$tree.off();
        this.$raw.off();
        this.$host.empty().removeData('jsonEditor');
    };

    JsonEditor.prototype.validate = function () {
        this._parseRaw();      // re-parse whatever is in the textarea right now
        return this.hasDoc;    // true = valid JSON
    };
    /* ---------------- internals ---------------- */

    JsonEditor.prototype._setStatus = function (msg, ok) {
        this.$status.text(msg)
            .removeClass('jse-status--ok jse-status--err')
            .addClass(ok ? 'jse-status--ok' : 'jse-status--err');
    };

    function typeOf(v) {
        if (v === null) return 'null';
        if (Array.isArray(v)) return 'array';
        return typeof v;
    }

    function esc(s) {
        return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    JsonEditor.prototype._getByPath = function (path) {
        var ref = this.data;
        for (var i = 0; i < path.length; i++) ref = ref[path[i]];
        return ref;
    };

    JsonEditor.prototype._parentByPath = function (path) {
        var ref = this.data;
        for (var i = 0; i < path.length - 1; i++) ref = ref[path[i]];
        return ref;
    };

    JsonEditor.prototype._stats = function () {
        var nodes = 0, depth = 0;
        (function walk(x, d) {
            nodes++;
            if (d > depth) depth = d;
            var t = typeOf(x);
            if (t === 'object') Object.keys(x).forEach(function (k) { walk(x[k], d + 1); });
            else if (t === 'array') x.forEach(function (c) { walk(c, d + 1); });
        })(this.data, 1);
        return { nodes: nodes, depth: depth };
    };

    JsonEditor.prototype._updateFooter = function (text) {
        var bytes = new Blob([text]).size;
        var size = bytes < 1024 ? bytes + ' B'
            : bytes < 1048576 ? (bytes / 1024).toFixed(1) + ' KB'
                : (bytes / 1048576).toFixed(2) + ' MB';
        this.$root.find('.jse-stat-size').text(size);
        if (this.hasDoc) {
            var s = this._stats();
            this.$root.find('.jse-stat-nodes').text(s.nodes + ' nodes');
            this.$root.find('.jse-stat-depth').text('depth ' + s.depth);
        } else {
            this.$root.find('.jse-stat-nodes').text('0 nodes');
            this.$root.find('.jse-stat-depth').text('depth 0');
        }
    };

    JsonEditor.prototype._writeRaw = function (pretty) {
        if (!this.hasDoc) return;
        this.suppressInput = true;
        var text = JSON.stringify(this.data, null, pretty === false ? undefined : 2);
        this.$raw.val(text);
        this.suppressInput = false;
        this._updateFooter(text);
    };

    JsonEditor.prototype._parseRaw = function () {
        var text = this.$raw.val();
        this._updateFooter(text);
        if ($.trim(text) === '') {
            this.hasDoc = false;
            this.data = undefined;
            this.$tree.html(EMPTY_HTML);
            this._setStatus('', true);
            return;
        }
        try {
            this.data = JSON.parse(text);
            this.hasDoc = true;
            this._setStatus('\u2713 valid JSON', true);
            this._renderTree();
            this._updateFooter(text);
        } catch (e) {
            this.hasDoc = false;
            var m = /position (\d+)/.exec(e.message);
            var extra = '';
            if (m) {
                var pos = +m[1];
                var line = text.slice(0, pos).split('\n').length;
                extra = ' (line ' + line + ')';
            }
            this._setStatus('\u2717 ' + e.message + extra, false);
        }
    };

    /* ---------------- tree rendering ---------------- */

    JsonEditor.prototype._renderTree = function () {
        var $rootUl = $('<ul class="jse-node"></ul>');
        $rootUl.append(this._buildNode(null, this.data, []));
        this.$tree.empty().append($rootUl);
    };

    JsonEditor.prototype._buildNode = function (key, value, path) {
        var self = this;
        var t = typeOf(value);
        var $li = $('<li></li>').data('path', path.slice());
        var $row = $('<span class="jse-row"></span>');

        var container = (t === 'object' || t === 'array');
        var $tog = $('<span class="jse-toggle">\u25be</span>');
        if (!container) $tog.addClass('jse-toggle--leaf').text('\u00b7');
        $row.append($tog);

        if (key !== null) {
            if (typeof key === 'number') {
                $row.append('<span class="jse-idx">' + key + '</span><span class="jse-punct">: </span>');
            } else {
                $row.append($('<span class="jse-key"></span>').text(key)).append('<span class="jse-punct">: </span>');
            }
        }

        if (container) {
            var open = t === 'array' ? '[' : '{';
            var close = t === 'array' ? ']' : '}';
            var n = t === 'array' ? value.length : Object.keys(value).length;
            $row.append('<span class="jse-punct">' + open + '</span>');
            $row.append('<span class="jse-count">' + n + (t === 'array' ? ' items' : ' keys') + '</span>');
            $row.append(this._rowTools(true));
            $li.append($row);
            var $ul = $('<ul class="jse-node"></ul>');
            if (t === 'array') {
                value.forEach(function (child, i) { $ul.append(self._buildNode(i, child, path.concat(i))); });
            } else {
                Object.keys(value).forEach(function (k) { $ul.append(self._buildNode(k, value[k], path.concat(k))); });
            }
            $li.append($ul);
            $li.append('<span class="jse-punct">' + close + '</span>');
        } else {
            var display = t === 'string' ? '"' + esc(value) + '"' : String(value);
            $row.append($('<span></span>').addClass('jse-val jse-val--' + t).html(display));
            $row.append(this._rowTools(false));
            $li.append($row);
        }
        return $li;
    };

    JsonEditor.prototype._rowTools = function (isContainer) {
        var $t = $('<span class="jse-rowtools"></span>');
        if (isContainer) $t.append('<button type="button" class="jse-mini jse-mini--add" title="Add child">+ add</button>');
        $t.append('<button type="button" class="jse-mini jse-mini--del" title="Delete">\u00d7</button>');
        return $t;
    };

    /* ---------------- events ---------------- */

    JsonEditor.prototype._bind = function () {
        var self = this;

        this.$raw.on('input.jse', function () {
            if (self.suppressInput) return;
            clearTimeout(self.debounceTimer);
            self.debounceTimer = setTimeout(function () { self._parseRaw(); }, 350);
        });


        // toggle collapse
        this.$tree.on('click.jse', '.jse-toggle:not(.jse-toggle--leaf)', function () {
            var $li = $(this).closest('li');
            $li.toggleClass('jse-collapsed');
            $(this).text($li.hasClass('jse-collapsed') ? '\u25b8' : '\u25be');
        });

        // edit value
        this.$tree.on('click.jse', '.jse-val', function () {
            if ($(this).find('input').length) return;
            var $span = $(this);
            var path = $span.closest('li').data('path');
            var current = self._getByPath(path);
            var t = typeOf(current);

            var rawVal = t === 'string' ? current : JSON.stringify(current);
            var $inp = $('<input class="jse-edit" type="text">').val(rawVal);
            var $sel = $('<select class="jse-edit"><option>string</option><option>number</option><option>boolean</option><option>null</option></select>').val(t);
            $span.empty().append($inp).append(' ').append($sel);
            $inp.focus().select();

            function commit() {
                var kind = $sel.val();
                var v = $inp.val();
                var parsed;
                try {
                    if (kind === 'string') parsed = v;
                    else if (kind === 'null') parsed = null;
                    else if (kind === 'boolean') parsed = (v === 'true' || v === '1');
                    else { parsed = Number(v); if (isNaN(parsed)) throw new Error('not a number'); }
                } catch (e) {
                    self._setStatus('\u2717 invalid value: ' + e.message, false);
                    self._renderTree();
                    return;
                }
                if (path.length === 0) self.data = parsed;
                else self._parentByPath(path)[path[path.length - 1]] = parsed;
                self._writeRaw();
                self._renderTree();
                self._setStatus('\u2713 value updated', true);
            }

            $inp.on('keydown', function (e) {
                if (e.key === 'Enter') commit();
                if (e.key === 'Escape') self._renderTree();
            });
            $sel.on('change', function () { $inp.focus(); });
            $inp.on('blur', function () {
                setTimeout(function () {
                    if ($span.find(':focus').length === 0 && $span.find('input').length) commit();
                }, 150);
            });
        });

        // edit key
        this.$tree.on('click.jse', '.jse-key', function () {
            if ($(this).find('input').length) return;
            var $span = $(this);
            var path = $span.closest('li').data('path');
            var oldKey = path[path.length - 1];
            var $inp = $('<input class="jse-edit" type="text">').val(oldKey);
            $span.empty().append($inp);
            $inp.focus().select();

            function commit() {
                var newKey = $inp.val();
                if (newKey === oldKey || newKey === '') { self._renderTree(); return; }
                var parent = self._parentByPath(path);
                if (Object.prototype.hasOwnProperty.call(parent, newKey)) {
                    self._setStatus('\u2717 key "' + newKey + '" already exists', false);
                    self._renderTree();
                    return;
                }
                var out = {};
                Object.keys(parent).forEach(function (k) {
                    if (k === oldKey) out[newKey] = parent[k];
                    else out[k] = parent[k];
                });
                if (path.length === 1) self.data = out;
                else {
                    var gp = self.data, i;
                    for (i = 0; i < path.length - 2; i++) gp = gp[path[i]];
                    gp[path[path.length - 2]] = out;
                }
                self._writeRaw();
                self._renderTree();
                self._setStatus('\u2713 key renamed', true);
            }

            $inp.on('keydown', function (e) {
                if (e.key === 'Enter') commit();
                if (e.key === 'Escape') self._renderTree();
            });
            $inp.on('blur', commit);
        });

        // add child
        this.$tree.on('click.jse', '.jse-mini--add', function () {
            var path = $(this).closest('li').data('path');
            var target = self._getByPath(path);
            if (Array.isArray(target)) {
                target.push('');
            } else {
                var base = 'newKey', k = base, n = 1;
                while (Object.prototype.hasOwnProperty.call(target, k)) k = base + (n++);
                target[k] = '';
            }
            self._writeRaw();
            self._renderTree();
            self._setStatus('\u2713 item added \u2014 click it to edit', true);
        });

        // delete node
        this.$tree.on('click.jse', '.jse-mini--del', function () {
            var path = $(this).closest('li').data('path');
            if (path.length === 0) {
                if (!confirm('Delete the entire document?')) return;
                self.data = {};
                self._writeRaw();
                self._renderTree();
                return;
            }
            var parent = self._parentByPath(path);
            var key = path[path.length - 1];
            if (Array.isArray(parent)) parent.splice(key, 1);
            else delete parent[key];
            self._writeRaw();
            self._renderTree();
            self._setStatus('\u2713 deleted', true);
        });

        // toolbar buttons
        this.$root.on('click.jse', '[data-jse]', function () {
            self._toolbarAction($(this).data('jse'));
        });

        // Ctrl+Enter to format (only inside this editor)
        this.$root.on('keydown.jse', function (e) {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                self._toolbarAction('format');
            }
        });
    };

    JsonEditor.prototype._toolbarAction = function (action) {
        var self = this;
        switch (action) {
            case 'format':
                this._parseRaw();
                if (this.hasDoc) { this._writeRaw(true); this._setStatus('\u2713 formatted', true); }
                break;
            case 'minify':
                this._parseRaw();
                if (this.hasDoc) { this._writeRaw(false); this._setStatus('\u2713 minified', true); }
                break;
            case 'validate':
                this._parseRaw();
                break;
            case 'expand':
                this.$tree.find('li.jse-collapsed').removeClass('jse-collapsed')
                    .children('.jse-row').children('.jse-toggle').text('\u25be');
                break;
            case 'collapse':
                this.$tree.find('li').each(function () {
                    if ($(this).children('ul.jse-node').length && $(this).parent().parent().is('li')) {
                        $(this).addClass('jse-collapsed')
                            .children('.jse-row').children('.jse-toggle').text('\u25b8');
                    }
                });
                break;
            case 'copy':
                (function (text) {
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                        navigator.clipboard.writeText(text).then(
                            function () { self._setStatus('\u2713 copied to clipboard', true); },
                            function () { self._fallbackCopy(text); }
                        );
                    } else self._fallbackCopy(text);
                })(this.$raw.val());
                break;
            case 'download':
                var blob = new Blob([this.$raw.val()], { type: 'application/json' });
                var a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = 'data.json';
                a.click();
                URL.revokeObjectURL(a.href);
                break;
            case 'clear':
                if (this.$raw.val() && !confirm('Clear everything?')) return;
                this.$raw.val('');
                this._parseRaw();
                break;
        }
    };

    JsonEditor.prototype._fallbackCopy = function (text) {
        var $ta = $('<textarea>').val(text).appendTo('body');
        $ta[0].select();
        try {
            document.execCommand('copy');
            this._setStatus('\u2713 copied to clipboard', true);
        } catch (e) {
            this._setStatus('\u2717 copy failed', false);
        }
        $ta.remove();
    };


    /* ---------------- jQuery plugin ---------------- */

    $.fn.initJsonEditor = function (initialJson, name, title) {
        return this.each(function () {
            var $host = $(this);
            var existing = $host.data('jsonEditor');
            if (existing) existing.destroy(); // re-init safely
            $host.data('jsonEditor', new JsonEditor($host, initialJson, name, title));
        });
    };

})(jQuery);