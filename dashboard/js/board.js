import { api, h, icon, chatCard } from './lib.js';

export async function board(root) {
  const [pins, ideas, pinned] = await Promise.all([api('/pins'), api('/ideas'), api('/chats?pinned=1&limit=50')]);
  const title = h('input', { class: 'field', placeholder: 'Idea title', style: 'flex:1;min-width:180px' });
  const body = h('input', { class: 'field', placeholder: 'A line of detail (optional)', style: 'flex:2;min-width:200px' });
  const add = async () => { if (!title.value.trim()) return; await api('/write', { kind: 'idea', title: title.value, body: body.value }); board(root); };
  root.replaceChildren(h('div', { class: 'page' }, h('h1', {}, 'Pins & Ideas'), h('p', { class: 'sub' }, 'Chats you pinned, and thoughts you want to keep.'),
    pinned.length ? [h('h2', {}, 'Pinned chats'), h('div', { class: 'cards', style: 'margin-bottom:26px' }, pinned.map((c) => chatCard(c, { compact: true, onSelect: () => (location.hash = '#/chat/' + c.id) })))] : null,
    h('h2', {}, 'Ideas'),
    h('div', { class: 'bar' }, title, body, h('button', { class: 'btn pri', onclick: add }, 'Add idea')),
    ideas.length ? h('div', { class: 'grid' }, ideas.map((i) => h('div', { class: 'note' }, h('h3', {}, i.title), i.body ? h('p', {}, i.body) : null))) : h('div', { class: 'empty' }, 'No ideas yet.'),
    pins.filter((p) => p.note).length ? [h('h2', { style: 'margin-top:26px' }, 'Notes on pins'), h('div', { class: 'grid' }, pins.filter((p) => p.note).map((p) => h('div', { class: 'note' }, h('p', {}, p.note))))] : null));
}

export async function projects(root) {
  const ps = await api('/projects');
  root.replaceChildren(h('div', { class: 'page' }, h('h1', {}, 'Projects'), h('p', { class: 'sub' }, 'A short note per project. Assistants read it first when they “wake up” on a topic.'),
    ps.length ? h('div', { class: 'grid' }, ps.map((p) => {
      const ta = h('textarea', { class: 'field', rows: 5, style: 'width:100%;resize:vertical', 'aria-label': 'Core note' }); ta.value = p.coreNote || '';
      return h('div', { class: 'note' }, h('h3', {}, p.name), h('div', { class: 'muted', style: 'font-size:13px;margin-bottom:8px' }, `${p.chats} chats`), ta,
        h('button', { class: 'btn sm', style: 'margin-top:8px', onclick: (e) => api('/write', { kind: 'core_note', project: p.name, note: ta.value }).then(() => (e.currentTarget.textContent = 'Saved')) }, 'Save note'));
    })) : h('div', { class: 'empty' }, 'No projects yet. They appear when a source groups chats into one, or when an assistant uses “remember”.')));
}
