// Interactive activities: multiple choice, fill in the blank, Parsons
// problems and coding exercises.
//
// A page embeds an activity with <div data-activity="<page>/<id>"></div>. The
// question comes from the activity server (server/), which also checks every
// answer, so answers never reach the browser. Set window.$docsify.activities
// = { api: "https://..." } to use a server on another origin.
(function () {
  // Read out by screen readers; there's no visible question-type header.
  const LABELS = {
    'multiple-choice': 'Multiple choice',
    'fill-in-the-blank': 'Fill in the blank',
    parsons: 'Arrange the blocks',
    code: 'Coding exercise',
  };
  let uid = 0;

  // ---------- Helpers ----------

  function apiBase() {
    const config = window.$docsify && window.$docsify.activities;
    return ((config && config.api) || '/api').replace(/\/$/, '');
  }

  async function request(path, body) {
    const res = await fetch(
      apiBase() + path,
      body && {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'The activity server returned HTTP ' + res.status);
    return data;
  }

  function h(tag, attrs, children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === undefined || value === false) continue;
      if (key === 'class') el.className = value;
      else if (key === 'html') el.innerHTML = value;
      else if (key === 'text') el.textContent = value;
      else el.setAttribute(key, value === true ? '' : value);
    }
    for (const child of [].concat(children || [])) el.append(child);
    return el;
  }

  function escapeHtml(text) {
    return String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  }

  function markdown(text) {
    return window.marked.parse(text || '');
  }

  function markdownInline(text) {
    return window.marked.parseInline(text || '');
  }

  function highlight(text, lang) {
    const grammar = window.Prism && Prism.languages[lang];
    return grammar ? Prism.highlight(text, grammar, lang) : escapeHtml(text);
  }

  function highlightWithin(el) {
    if (!window.Prism) return;
    el.querySelectorAll('pre code[class*="language-"]').forEach((code) => Prism.highlightElement(code));
  }

  // Docsify's own copy of a fenced block gets data-lang and the site's code
  // styles; markdown rendered here needs the same.
  function renderMarkdown(el, text) {
    el.innerHTML = markdown(text);
    el.querySelectorAll('pre > code[class*="language-"]').forEach((code) => {
      code.parentElement.setAttribute('data-lang', code.className.replace(/.*language-(\S+).*/, '$1'));
    });
    highlightWithin(el);
  }

  function lineCount(text) {
    const count = text.split('\n').length;
    return text.endsWith('\n') && count > 1 ? count - 1 : count;
  }

  // ---------- Shared frame: label, prompt, body, buttons, feedback ----------

  function frame(data) {
    const prompt = h('div', { class: 'activity__prompt' });
    renderMarkdown(prompt, data.prompt);
    const ui = {
      body: h('div', { class: 'activity__body' }),
      actions: h('div', { class: 'activity__actions' }),
      feedback: h('div', { class: 'activity__feedback', role: 'status', 'aria-live': 'polite' }),
    };
    const challenge = data.kind === 'challenge';
    ui.root = h('section', {
      class: 'activity activity--' + data.type + (challenge ? ' is-challenge' : ''),
      'aria-label': LABELS[data.type] + (challenge ? ' (challenge)' : ''),
    }, [
      challenge ? h('p', { class: 'activity__challenge-note', text: 'Only your first answer counts toward your grade.' }) : [],
      prompt,
      ui.body,
      ui.actions,
      ui.feedback,
    ]);
    return ui;
  }

  function button(text, onClick, secondary) {
    const btn = h('button', { type: 'button', class: secondary ? 'is-secondary' : '', text });
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        await onClick();
      } finally {
        btn.disabled = false;
      }
    });
    return btn;
  }

  function showFeedback(ui, state, content) {
    ui.feedback.className = 'activity__feedback' + (state ? ' is-' + state : '');
    ui.feedback.replaceChildren(...[].concat(content || []));
    if (state === 'correct') ui.root.classList.add('is-complete');
  }

  function verdict(correct, extra) {
    const parts = [h('strong', { text: correct ? '✓ Correct!' : '✗ Not quite.' })];
    if (extra) parts.push(' ', h('span', { html: markdownInline(extra) }));
    return h('p', {}, parts);
  }

  // Sends a response and shows the result, or the error if checking failed.
  async function check(ui, id, response, show) {
    try {
      const result = await request('/check', { id, response });
      show(result);
    } catch (err) {
      showFeedback(ui, 'error', h('p', { text: err.message }));
    }
  }

  function explanation(result) {
    return result.explanation ? h('div', { class: 'activity__explanation', html: markdown(result.explanation) }) : [];
  }

  // ---------- Multiple choice ----------

  function multipleChoice(id, data, ui) {
    const name = 'activity-' + ++uid;
    if (data.multiple) ui.body.append(h('p', { class: 'activity__hint', text: 'Select all that apply.' }));
    const choices = data.choices.map((text, i) => {
      const input = h('input', { type: data.multiple ? 'checkbox' : 'radio', name, value: i });
      const label = h('label', { class: 'activity__choice' }, [input, h('span', { html: markdownInline(text) })]);
      input.addEventListener('change', () => choices.forEach((c) => c.label.classList.remove('is-correct', 'is-incorrect')));
      return { input, label };
    });
    ui.body.append(h('div', { class: 'activity__choices', role: 'group' }, choices.map((c) => c.label)));

    ui.actions.append(
      button('Check', () => {
        const selected = choices.flatMap((c, i) => (c.input.checked ? [i] : []));
        return check(ui, id, { selected }, (result) => {
          // Only single-answer questions say which choice was wrong; for
          // select-all, that would give the answer away.
          if (!data.multiple || result.correct) {
            selected.forEach((i) => choices[i].label.classList.add(result.correct ? 'is-correct' : 'is-incorrect'));
          }
          const notes = result.feedback.map((text) => h('p', { html: markdownInline(text) }));
          showFeedback(ui, result.correct ? 'correct' : 'incorrect', [verdict(result.correct), ...notes, explanation(result)]);
        });
      }),
    );
  }

  // ---------- Fill in the blank ----------

  function fillInTheBlank(id, data, ui) {
    const inputs = [];
    const makeInput = (seg) => {
      const input = h('input', {
        type: 'text',
        class: 'activity__blank',
        size: seg.size,
        autocomplete: 'off',
        autocapitalize: 'off',
        spellcheck: 'false',
        'aria-label': 'Blank ' + (seg.blank + 1),
      });
      input.addEventListener('input', () => input.classList.remove('is-correct', 'is-incorrect'));
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') checkButton.click();
      });
      inputs[seg.blank] = input;
      return input;
    };

    if (data.format === 'code') {
      const code = h('code', { class: 'language-' + data.lang });
      for (const seg of data.segments) {
        code.append(typeof seg === 'string' ? h('span', { html: highlight(seg, data.lang) }) : makeInput(seg));
      }
      ui.body.append(h('pre', { class: 'activity__code' }, code));
    } else {
      const text = data.segments
        .map((seg) => (typeof seg === 'string' ? seg : '<span data-blank="' + seg.blank + '"></span>'))
        .join('');
      const div = h('div', { class: 'activity__text', html: markdown(text) });
      div.querySelectorAll('[data-blank]').forEach((slot) => {
        slot.replaceWith(makeInput(data.segments.find((s) => s.blank === Number(slot.dataset.blank))));
      });
      ui.body.append(div);
    }

    const checkButton = button('Check', () =>
      check(ui, id, { answers: inputs.map((i) => i.value) }, (result) => {
        result.blanks.forEach((ok, i) => {
          inputs[i].classList.remove('is-correct', 'is-incorrect');
          inputs[i].classList.add(ok ? 'is-correct' : 'is-incorrect');
        });
        const wrong = result.blanks.filter((ok) => !ok).length;
        const note = result.correct ? '' : wrong === 1 ? 'One blank is wrong.' : wrong + ' blanks are wrong.';
        showFeedback(ui, result.correct ? 'correct' : 'incorrect', [verdict(result.correct, note), explanation(result)]);
      }),
    );
    ui.actions.append(checkButton);
  }

  // ---------- Parsons problems ----------

  function parsons(id, data, ui) {
    const texts = new WeakMap();
    const source = h('ul', { class: 'parsons__list parsons__source', 'aria-label': 'Blocks' });
    const target = h('ul', { class: 'parsons__list parsons__target', 'aria-label': 'Your solution' });

    const changed = () => {
      target.classList.remove('is-correct');
      ui.root.querySelectorAll('.is-misplaced').forEach((b) => b.classList.remove('is-misplaced'));
    };
    const toggle = (block) => {
      (block.parentElement === source ? target : source).append(block);
      block.focus();
      changed();
    };

    for (const text of data.blocks) {
      const block = h('li', { class: 'parsons__block', tabindex: '0' }, h('code', { html: highlight(text, data.lang) }));
      texts.set(block, text);
      block.addEventListener('keydown', (e) => {
        const prev = block.previousElementSibling;
        const next = block.nextElementSibling;
        if (e.key === 'Enter' || e.key === ' ') toggle(block);
        else if (e.key === 'ArrowUp' && e.altKey && prev) prev.before(block), changed();
        else if (e.key === 'ArrowDown' && e.altKey && next) next.after(block), changed();
        else if (e.key === 'ArrowUp' && prev) prev.focus();
        else if (e.key === 'ArrowDown' && next) next.focus();
        else return;
        e.preventDefault();
        block.focus();
      });
      source.append(block);
    }

    ui.body.append(
      h('p', {
        class: 'activity__hint',
        text: 'Drag blocks into your solution, or click a block to move it. Keyboard: Enter moves a block, Alt+↑/↓ reorders it.',
      }),
      h('div', { class: 'parsons' }, [
        h('div', { class: 'parsons__column' }, [h('div', { class: 'parsons__heading', text: 'Blocks' }), source]),
        h('div', { class: 'parsons__column' }, [h('div', { class: 'parsons__heading', text: 'Your solution' }), target]),
      ]),
    );
    enableDrag(ui.root, [source, target], toggle, changed);

    ui.actions.append(
      button('Check', () => {
        const blocks = [...target.querySelectorAll('.parsons__block')];
        return check(ui, id, { order: blocks.map((b) => texts.get(b)) }, (result) => {
          changed();
          if (result.correct) target.classList.add('is-correct');
          (result.misplaced || []).forEach((i) => blocks[i].classList.add('is-misplaced'));
          showFeedback(ui, result.correct ? 'correct' : 'incorrect', [verdict(result.correct, result.message), explanation(result)]);
        });
      }),
    );
  }

  // Pointer-based drag and drop, so it works with a mouse, a pen and touch.
  // A press that doesn't move counts as a click.
  function enableDrag(root, lists, onClick, onDrop) {
    root.addEventListener('pointerdown', (e) => {
      const block = e.target.closest('.parsons__block');
      if (!block || e.button !== 0) return;
      e.preventDefault(); // no text selection while dragging
      block.focus({ preventScroll: true });
      const startX = e.clientX;
      const startY = e.clientY;
      let placeholder = null;
      let offsetX = 0;
      let offsetY = 0;

      const move = (ev) => {
        if (!placeholder) {
          if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
          const rect = block.getBoundingClientRect();
          offsetX = startX - rect.left;
          offsetY = startY - rect.top;
          placeholder = h('li', { class: 'parsons__placeholder' });
          placeholder.style.height = rect.height + 'px';
          block.after(placeholder);
          block.style.width = rect.width + 'px';
          block.classList.add('is-dragging');
        }
        block.style.left = ev.clientX - offsetX + 'px';
        block.style.top = ev.clientY - offsetY + 'px';

        const list = lists.find((l) => {
          const r = l.getBoundingClientRect();
          return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top - 24 && ev.clientY <= r.bottom + 24;
        });
        if (!list) return;
        const before = [...list.children].find((c) => {
          if (c === block || c === placeholder) return false;
          const r = c.getBoundingClientRect();
          return ev.clientY < r.top + r.height / 2;
        });
        if (before) list.insertBefore(placeholder, before);
        else list.append(placeholder);
      };

      const end = (ev) => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        if (placeholder) {
          placeholder.replaceWith(block);
          block.removeAttribute('style');
          block.classList.remove('is-dragging');
          onDrop();
        } else if (ev.type === 'pointerup') {
          onClick(block);
        }
      };

      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    });
  }

  // ---------- Coding exercises ----------
  //
  // Locked and editable parts are separate <pre> blocks that look like one
  // editor with continuous line numbers. Editable parts are
  // pre[data-lang] > code[contenteditable], so editor.js gives them live
  // highlighting and undo, like the other runnable snippets.

  function textOffset(el, node, offset) {
    const range = document.createRange();
    range.selectNodeContents(el);
    range.setEnd(node, offset);
    return range.toString().length;
  }

  // Replaces the selection in an editable <code> with plain text, then fires
  // an input event so editor.js re-highlights and records an undo step.
  function replaceSelection(code, text, inputType) {
    const range = window.getSelection().getRangeAt(0);
    const start = textOffset(code, range.startContainer, range.startOffset);
    const end = textOffset(code, range.endContainer, range.endOffset);
    const old = code.textContent;
    code.textContent = old.slice(0, start) + text + old.slice(end);

    const caret = start + text.length;
    const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
    const node = walker.nextNode();
    if (node) window.getSelection().collapse(node, Math.min(caret, node.length));
    code.dispatchEvent(new InputEvent('input', { bubbles: true, inputType }));
  }

  function codapiUrl() {
    const settings = document.querySelector('codapi-settings');
    return ((settings && settings.getAttribute('url')) || 'https://codapi.lunaghs.dev/v1').replace(/\/$/, '');
  }

  function codeExercise(id, data, ui) {
    const parts = data.parts.map((part, i) => {
      const code = h('code', { class: 'language-' + data.lang, html: highlight(part.text, data.lang) });
      if (part.editable) {
        Object.assign(code, { contentEditable: 'true', spellcheck: false });
        code.setAttribute('aria-label', 'Editable code');
        code.addEventListener('keydown', (e) => {
          if (e.key === 'Tab' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
            e.preventDefault();
            document.execCommand('insertText', false, '    ');
          } else if (e.key === 'Escape') {
            code.blur();
          }
        });
        // Paste plain text only, so pasted lines keep their line breaks.
        code.addEventListener('paste', (e) => {
          e.preventDefault();
          replaceSelection(code, e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n'), 'insertFromPaste');
        });
      }
      const gutter = h('span', { class: 'code-exercise__gutter', 'aria-hidden': 'true' });
      const pre = h('pre', part.editable ? { 'data-lang': data.lang } : {}, code);
      const row = h('div', { class: 'code-exercise__part ' + (part.editable ? 'is-editable' : 'is-locked') }, [gutter, pre]);
      return { part, code, gutter, row, key: i };
    });
    const editable = parts.filter((p) => p.part.editable);

    const renumber = () => {
      let line = 1;
      const total = parts.reduce((sum, p) => sum + lineCount(p.code.textContent), 0);
      const width = String(total).length + 'ch';
      for (const p of parts) {
        p.gutter.style.width = width;
        const count = lineCount(p.code.textContent);
        let html = '';
        for (let i = 0; i < count; i++) html += '<span>' + line++ + '</span>';
        if (p.gutter.innerHTML !== html) p.gutter.innerHTML = html;
      }
    };
    const observer = new MutationObserver(renumber);
    editable.forEach((p) => observer.observe(p.code, { childList: true, subtree: true, characterData: true }));
    renumber();

    const output = h('div', { class: 'code-exercise__output', hidden: true });
    const program = () =>
      parts.map((p) => (p.part.editable ? p.code.textContent.replace(/\n+$/, '') : p.part.text)).join('\n');

    ui.body.append(
      h('p', { class: 'activity__hint', text: 'Only the highlighted lines can be edited. Press Esc, then Tab, to leave the editor.' }),
      h('div', { class: 'code-exercise' }, parts.map((p) => p.row)),
    );
    if (data.tests.length) {
      const expected = h('div', { class: 'code-exercise__expected' });
      for (const test of data.tests) {
        expected.append(
          h('div', { class: 'activity__hint', text: data.tests.length > 1 ? 'Expected output (' + test.name + '):' : 'Expected output:' }),
          h('pre', { class: 'activity__output' }, h('code', { text: test.output })),
        );
      }
      ui.body.append(expected);
    }
    ui.body.append(output);

    const showOutput = (title, text) => {
      output.hidden = false;
      output.replaceChildren(h('div', { class: 'activity__hint', text: title }), h('pre', { class: 'activity__output' }, h('code', { text: text || '(no output)' })));
    };

    const run = async () => {
      showOutput('Running…', ' ');
      try {
        const res = await fetch(codapiUrl() + '/exec', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sandbox: data.sandbox, command: 'run', files: { '': program() } }),
        });
        if (!res.ok) throw new Error('The code runner returned HTTP ' + res.status);
        const result = await res.json();
        showOutput(result.ok ? 'Output:' : 'Output (the program failed):', [result.stdout, result.stderr].filter(Boolean).join('\n'));
      } catch (err) {
        showOutput('Couldn’t run the code:', err.message);
      }
    };

    const submit = () => {
      showFeedback(ui, 'pending', h('p', { text: 'Checking…' }));
      return check(ui, id, { regions: editable.map((p) => p.code.textContent) }, (result) => {
        const content = [verdict(result.correct, result.correct ? 'All tests passed.' : '')];
        if (result.error) {
          content.push(h('p', { text: 'Your program didn’t compile:' }), h('pre', { class: 'activity__output' }, h('code', { text: result.error })));
        }
        const list = h('ul', { class: 'code-exercise__tests' });
        for (const test of result.tests) {
          const item = h('li', { class: test.passed ? 'is-passed' : 'is-failed' }, [
            (test.passed ? '✓ ' : '✗ ') + test.name + (test.hidden ? ' (hidden test)' : ''),
          ]);
          if (!test.passed && !test.hidden && !result.error) {
            item.append(
              h('div', { class: 'activity__hint', text: 'Expected:' }),
              h('pre', { class: 'activity__output' }, h('code', { text: test.expected || '(no output)' })),
              h('div', { class: 'activity__hint', text: 'Your program printed:' }),
              h('pre', { class: 'activity__output' }, h('code', { text: [test.actual, test.stderr].filter(Boolean).join('\n') || '(no output)' })),
            );
          }
          list.append(item);
        }
        content.push(list, explanation(result));
        showFeedback(ui, result.correct ? 'correct' : 'incorrect', content);
      });
    };

    const reset = () => {
      editable.forEach((p) => (p.code.innerHTML = highlight(p.part.text, data.lang)));
      output.hidden = true;
      showFeedback(ui, null, []);
    };

    ui.actions.append(button('Check', submit), button('Run', run, true), button('Reset', reset, true));
  }

  // ---------- Mounting ----------

  const RENDERERS = {
    'multiple-choice': multipleChoice,
    'fill-in-the-blank': fillInTheBlank,
    parsons,
    code: codeExercise,
  };

  async function mount(el, completed) {
    if (el.dataset.mounted) return;
    el.dataset.mounted = 'true';
    const id = el.dataset.activity;
    el.replaceChildren(h('p', { class: 'activity__loading', text: 'Loading activity…' }));
    try {
      const data = await request('/activity?id=' + encodeURIComponent(id));
      const render = RENDERERS[data.type];
      if (!render) throw new Error('Unknown activity type "' + data.type + '"');
      const ui = frame(data);
      render(id, data, ui);
      if (completed.includes(id)) ui.root.classList.add('is-complete');
      el.replaceChildren(ui.root);
    } catch (err) {
      el.replaceChildren(
        h('div', { class: 'activity activity--error' }, [
          h('strong', { text: 'Couldn’t load this activity. ' }),
          h('span', { text: err.message }),
        ]),
      );
    }
  }

  // A note above the first activity saying whether answers are being saved.
  function statusNote(me) {
    const user = me && me.user;
    const signedIn = user ? 'Signed in' + (user.name ? ' as ' + user.name : '') + ' through Canvas. ' : '';
    const text = !user
      ? 'You’re not signed in, so your answers won’t be saved. To get credit, open this page from your Canvas course.'
      : user.role === 'test_student'
        ? signedIn + 'Progress is saved, but Canvas doesn’t accept grades for the Test Student, so no score is sent. Use a real student account to test grading.'
        : signedIn + 'Your progress on this page is saved.';
    const note = h('div', { class: 'activity-status' + (user ? ' is-signed-in' : ''), role: 'note', text });
    if (user) note.append(' ', h('a', { href: '#/account', text: 'See all your progress.' }));
    return note;
  }

  // ---------- Account page (docs/account.md) ----------

  function progressRow(label, done, total, detail) {
    return h('div', { class: 'account__row' }, [
      h('span', { class: 'account__row-label', text: label }),
      h('progress', { value: done, max: total, 'aria-label': label + ': ' + done + ' of ' + total }),
      h('span', { class: 'account__row-count', text: done + ' / ' + total + (detail ? ' · ' + detail : '') }),
    ]);
  }

  async function mountAccount(el) {
    el.replaceChildren(h('p', { class: 'activity__loading', text: 'Loading your progress…' }));
    let data;
    try {
      data = await request('/progress');
    } catch (err) {
      el.replaceChildren(h('div', { class: 'activity activity--error', text: 'Couldn’t load your progress. ' + err.message }));
      return;
    }
    if (!data.user) {
      el.replaceChildren(
        h('p', { text: 'You’re not signed in. Open the notes from your Canvas course, then come back here to see your progress.' }),
      );
      return;
    }

    const user = data.user;
    const intro = [h('p', { text: 'Signed in' + (user.name ? ' as ' + user.name : '') + ' through Canvas.' })];
    if (user.role === 'test_student') {
      intro.push(h('p', { class: 'activity__hint', text: 'This is Canvas’s Test Student: progress is saved here, but no grades are sent to Canvas.' }));
    }
    if (user.role === 'instructor') {
      intro.push(h('p', {}, [h('a', { href: '/instructor/grades', target: '_blank', text: 'Open the grades status page' }), ' to see every student’s progress and what was sent to Canvas.']));
    }

    // Totals across every page.
    const sum = (pick) => data.pages.reduce((n, p) => n + pick(p), 0);
    const totals = h('section', { class: 'account__card account__totals' }, [
      h('h2', { text: 'Overall' }),
      progressRow('Participation', sum((p) => p.participation.done), sum((p) => p.participation.total)),
      progressRow('Challenges', sum((p) => p.challenge.done), sum((p) => p.challenge.total), 'correct on the first try'),
    ]);

    const pages = data.pages.map((p) => {
      const rows = [];
      if (p.participation.total) rows.push(progressRow('Participation', p.participation.done, p.participation.total));
      if (p.challenge.total) {
        const left = p.challenge.total - p.challenge.attempted;
        rows.push(progressRow('Challenges', p.challenge.done, p.challenge.total, left ? left + ' not tried yet' : 'all tried'));
      }
      const complete = p.participation.done === p.participation.total && p.challenge.attempted === p.challenge.total;
      return h('section', { class: 'account__card' + (complete ? ' is-complete' : '') }, [
        h('h3', {}, h('a', { href: '#/' + p.page, text: p.title })),
        ...rows,
      ]);
    });

    el.replaceChildren(
      ...intro,
      totals,
      h('h2', { text: 'By page' }),
      pages.length ? h('div', { class: 'account__pages' }, pages) : h('p', { text: 'No pages have activities yet.' }),
    );
  }

  async function mountPage(page) {
    const mounts = [...document.querySelectorAll('.markdown-section [data-activity]')];
    if (!mounts.length) return;
    // Who's signed in, and what they've already finished on this page.
    const me = await request('/me?page=' + encodeURIComponent(page)).catch(() => null);
    mounts[0].before(statusNote(me));
    mounts.forEach((el) => mount(el, (me && me.completed) || []));
  }

  window.$docsify = window.$docsify || {};
  window.$docsify.plugins = (window.$docsify.plugins || []).concat(function (hook, vm) {
    hook.doneEach(function () {
      // "/memory/pointers" -> "memory/pointers", the prefix of its activity ids
      mountPage(vm.route.path.replace(/^\/+|\.md$/g, ''));
      document.querySelectorAll('.markdown-section [data-account]').forEach(mountAccount);
    });
  });
})();
