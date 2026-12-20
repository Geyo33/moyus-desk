<script lang="ts">
  // The Wardrobe (shop and wardrobe in one): slots down the left, 2 cards per row, Goals.
  // A thumbnail click tries the item on Moyu; the card's button buys, wears or takes off.
  import { SLOTS, type ItemInfo, type Slot } from '$lib/companion/items';
  import { SLOT_LABEL } from '$lib/shop/catalog';
  import type { Card, WardrobePayload } from '$lib/shop/wardrobe';
  import type { WardrobeAction } from './protocol';
  import { boxOf, thumbParts, thumbScale } from './thumbs';

  type Props = { payload: WardrobePayload; items: Record<string, ItemInfo>; onaction: (a: WardrobeAction) => void };
  let { payload, items, onaction }: Props = $props();

  /** Thumbnails: CSS px per sprite px (whole screen px, so rows don't come out uneven). */
  const THUMB = thumbScale(window.devicePixelRatio || 1);
  /** Thumbnail backdrop per slot. */
  const TINT: Record<Slot, string> = {
    head: '#efe8fd', hair: '#fdeee4', face: '#e6f6ef', outfit: '#e6effc', deskDecor: '#eef5e3', deskAction: '#fdf3df', background: '#f3ede4',
  };
  let open = $state<Slot | 'goals'>('head');
  /** The card whose "Buy" was clicked once (the second click buys). */
  let confirming = $state<string | null>(null);

  const all = $derived(open === 'goals' ? [] : payload.slots[open]);
  /** Drawn items get a card; the coming-soon ideas share one "More items soon" box. */
  const cards = $derived(all.filter((c) => c.state.kind !== 'soon'));
  const soon = $derived(all.filter((c) => c.state.kind === 'soon'));
  /** Faded stand-in shown in the box when a slot has nothing drawn yet. */
  const GHOST: Record<Slot, string> = { head: '🧢', hair: '✂️', face: '👓', outfit: '👕', deskDecor: '📚', deskAction: '☕', background: '🖼️' };
  const tryingName = $derived(
    payload.trying ? (Object.values(payload.slots).flat().find((c) => c.id === payload.trying)?.name ?? null) : null,
  );

  function tryOn(c: Card) {
    confirming = null;
    onaction({ kind: 'try', id: c.id });
  }
  /** The second click of a double-click (detail 2) never confirms: the confirm is there to stop accidents. */
  function buy(c: Card, e: MouseEvent) {
    if (e.detail > 1) return;
    if (confirming === c.id) {
      confirming = null;
      onaction({ kind: 'buy', id: c.id });
    } else confirming = c.id;
  }
  function pick(s: Slot | 'goals') {
    open = s;
    confirming = null;
  }
</script>

<div class="wardrobe">
  <header>
    <h1>Wardrobe</h1>
    <span class="balance"><span class="star">★</span> {payload.balance}</span>
  </header>
  <div class="body">
    <nav>
      {#each SLOTS as s (s)}
        <button class:on={open === s} onclick={() => pick(s)}>{SLOT_LABEL[s]}</button>
      {/each}
      <hr />
      <button class:on={open === 'goals'} onclick={() => pick('goals')}>Goals</button>
    </nav>
    <section>
      {#if payload.message}<p class="message">{payload.message}</p>{/if}
      {#if open === 'goals'}
        <ul class="goals">
          {#each payload.goals as g (g.itemId)}
            <li class:done={g.done}>
              <div class="goal-head"><strong>{g.name}</strong>{#if g.done}<span class="tick">✓</span>{/if}</div>
              <div class="goal-text">{g.text}</div>
              {#if !g.done && g.note}
                <div class="count">{g.note}</div>
              {:else if !g.done}
                <div class="bar"><div class="fill" style:width="{(100 * g.have) / g.need}%"></div></div>
                <div class="count">{g.have}/{g.need}</div>
              {/if}
            </li>
          {/each}
        </ul>
      {:else if cards.length === 0 && soon.length === 0}
        <p class="empty">Nothing here yet.</p>
      {:else}
        {#if cards.length}
          <div class="cards">
            {#each cards as c (c.id)}
              {@const info = items[c.id]}
              <div class="card" class:trying={payload.trying === c.id} style:--tint={TINT[c.slot]}>
                <button class="thumb" aria-label="Try on {c.name}" onclick={() => tryOn(c)}>
                  {#if info && info.slot === 'background'}
                    <img class="room" src="/sprites/{info.image}" alt="" />
                  {:else if info}
                    {@const parts = thumbParts(info)}
                    {@const box = boxOf(parts)}
                    <span class="parts" style:width="{box.w * THUMB}px" style:height="{box.h * THUMB}px">
                      {#each parts as p (p.image)}
                        <img src="/sprites/{p.image}" alt="" style:left="{p.x * THUMB}px" style:top="{p.y * THUMB}px" style:width="{p.stripW * THUMB}px" style:height="{p.h * THUMB}px" />
                      {/each}
                    </span>
                    {#if info.sleeves}
                      <span class="chips">{#each info.sleeves as col, i (i)}<span style:background={col}></span>{/each}</span>
                    {/if}
                  {/if}
                </button>
                <div class="name">{c.name}{#if c.isNew}<span class="new">new</span>{/if}</div>
                {#if c.state.kind === 'worn'}
                  <button class="act worn" onclick={() => onaction({ kind: 'takeOff', slot: c.slot })}>Worn</button>
                {:else if c.state.kind === 'wear'}
                  <button class="act" onclick={() => onaction({ kind: 'wear', id: c.id })}>Wear</button>
                {:else if c.state.kind === 'buy'}
                  <button class="act buy" disabled={!c.state.affordable} onclick={(e) => buy(c, e)}>
                    {confirming === c.id ? 'Sure?' : 'Buy'} {c.state.price} ★
                  </button>
                {:else if c.state.kind === 'locked'}
                  <span class="state">🔒 {c.state.goal}</span>
                {/if}
              </div>
            {/each}
          </div>
        {/if}
        {#if soon.length}
          <div class="more">
            {#if !cards.length}<div class="ghost" aria-hidden="true">{GHOST[open]}</div>{/if}
            <strong>More items soon</strong>
            <div class="ideas">
              {#each soon as c, i (c.id)}{#if i}{' · '}{/if}<span
                  >{c.name}{#if c.state.kind === 'soon' && c.state.unlocked}{' (unlocked)'}{/if}{#if c.isNew}<span class="new">new</span>{/if}</span
                >{/each}
            </div>
          </div>
        {/if}
      {/if}
    </section>
  </div>
  {#if payload.trying}
    <footer>
      <span>Trying on: {tryingName}</span>
      <button onclick={() => onaction({ kind: 'putBack' })}>Put back</button>
    </footer>
  {/if}
</div>

<style>
  .wardrobe {
    display: flex;
    flex-direction: column;
    height: 100%;
    --ink: #2b2140;
    --purple: #7a5bd6;
    --purple-soft: rgba(122, 91, 214, 0.13);
    --line: #e9e2f6;
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 12px;
  }
  h1 {
    font-size: 17px;
    margin: 0;
    padding-left: 9px;
    border-left: 4px solid var(--purple);
    line-height: 1.1;
  }
  .balance {
    padding: 3px 10px;
    border-radius: 999px;
    background: linear-gradient(#fff7df, #ffefc2);
    border: 1px solid #f0d58e;
    color: #7a5200;
    font-weight: 700;
  }
  .star {
    color: #e3a21a;
  }
  .body {
    display: flex;
    gap: 10px;
    flex: 1;
    min-height: 0;
  }
  /* The slot list sits on its own tinted rail; the selected slot is a light pill on it. */
  nav {
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 84px;
    flex: none;
    padding: 6px 5px;
    border-radius: 12px;
    background: #f1ebfb;
    overflow-y: auto;
  }
  nav button {
    border: none;
    background: transparent;
    text-align: left;
    padding: 5px 8px;
    border-radius: 7px;
    font: inherit;
    color: inherit;
    cursor: pointer;
    border-left: 3px solid transparent;
  }
  nav button:hover {
    background: rgba(255, 255, 255, 0.6);
  }
  nav button.on {
    background: white;
    box-shadow: 0 1px 2px rgba(43, 33, 64, 0.1);
    border-left-color: var(--purple);
    color: #4b33a8;
    font-weight: 600;
  }
  nav hr {
    width: 100%;
    border: none;
    border-top: 1px solid #ddd2f2;
    margin: 5px 4px;
    width: auto;
  }
  section {
    flex: 1;
    overflow-y: auto;
    min-width: 0;
  }
  .message {
    margin: 0 0 8px;
    padding: 5px 9px;
    border-radius: 7px;
    background: #fdecec;
    color: #a33d42;
  }
  .empty {
    color: rgba(43, 33, 64, 0.6);
  }
  .cards {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    /* Room for the card shadows inside the scrolling area. */
    padding: 2px 3px 6px;
  }
  .card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    padding: 6px 6px 8px;
    border-radius: 10px;
    background: white;
    border: 1px solid var(--line);
    box-shadow: 0 1px 2px rgba(43, 33, 64, 0.08);
    transition: box-shadow 0.12s, border-color 0.12s;
  }
  .card:hover {
    border-color: #d3c6f2;
    box-shadow: 0 2px 6px rgba(43, 33, 64, 0.12);
  }
  .card.trying {
    border-color: var(--purple);
    box-shadow: inset 0 0 0 1px var(--purple), 0 2px 6px rgba(122, 91, 214, 0.25);
  }
  .more {
    margin: 8px 3px 6px;
    padding: 10px;
    border: 1px dashed #d8cdee;
    border-radius: 10px;
    text-align: center;
    color: rgba(43, 33, 64, 0.6);
  }
  .more .ghost {
    font-size: 30px;
    opacity: 0.2;
    filter: grayscale(1);
  }
  .more .ideas {
    margin-top: 4px;
    font-size: 12px;
  }
  .thumb {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    width: 100%;
    height: 72px;
    border: none;
    border-radius: 7px;
    background: radial-gradient(circle at 50% 40%, white 0%, var(--tint) 75%);
    cursor: pointer;
    overflow: hidden;
    padding: 0;
  }
  .thumb:focus-visible {
    outline: 2px solid var(--purple);
    outline-offset: -2px;
  }
  .parts {
    position: relative;
    display: block;
    flex: none;
    overflow: hidden; /* a looping item's strip shows its first frame only */
  }
  .parts img {
    position: absolute;
  }
  img {
    image-rendering: pixelated;
  }
  .room {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .chips {
    display: flex;
    gap: 2px;
  }
  .chips span {
    width: 8px;
    height: 8px;
    border-radius: 2px;
    box-shadow: 0 0 0 1px rgba(43, 33, 64, 0.15);
  }
  .name {
    font-size: 12px;
    font-weight: 600;
    text-align: center;
  }
  .new {
    margin-left: 4px;
    padding: 0 5px;
    border-radius: 4px;
    background: #ef6b5b;
    color: white;
    font-size: 10px;
    font-weight: 700;
  }
  .act {
    border: none;
    border-radius: 999px;
    padding: 3px 12px;
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    background: var(--purple-soft);
    color: #4b33a8;
  }
  .act:hover {
    filter: brightness(0.96);
  }
  .act.worn {
    background: var(--purple);
    color: white;
  }
  .act.buy {
    background: linear-gradient(#4cae69, #3a9558);
    color: white;
  }
  .act.buy:disabled {
    background: rgba(43, 33, 64, 0.1);
    color: rgba(43, 33, 64, 0.45);
    cursor: default;
    filter: none;
  }
  .state {
    font-size: 11px;
    padding: 2px 8px;
    border-radius: 999px;
    background: rgba(43, 33, 64, 0.06);
    color: rgba(43, 33, 64, 0.65);
    text-align: center;
  }
  .goals {
    list-style: none;
    margin: 0;
    padding: 2px 3px 6px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .goals li {
    padding: 8px 10px;
    border-radius: 10px;
    background: white;
    border: 1px solid var(--line);
  }
  .goals li.done {
    background: #eef8f1;
    border-color: #cbe8d4;
  }
  .goal-head {
    display: flex;
    justify-content: space-between;
  }
  .tick {
    color: #3a9558;
    font-weight: 700;
  }
  .goal-text,
  .count {
    font-size: 12px;
    color: rgba(43, 33, 64, 0.7);
  }
  .bar {
    height: 7px;
    margin-top: 5px;
    border-radius: 4px;
    background: rgba(43, 33, 64, 0.08);
    overflow: hidden;
  }
  .fill {
    height: 100%;
    border-radius: 4px;
    background: linear-gradient(90deg, #9a7be8, var(--purple));
  }
  footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-top: 10px;
    padding: 7px 8px 7px 12px;
    border-radius: 10px;
    background: var(--purple-soft);
    color: #4b33a8;
    font-weight: 600;
  }
  footer button {
    border: 1px solid var(--purple);
    border-radius: 999px;
    padding: 3px 12px;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
    background: white;
    color: #4b33a8;
  }
</style>
