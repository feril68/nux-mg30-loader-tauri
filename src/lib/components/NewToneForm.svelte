<script lang="ts">
  interface Props {
    songName: string;
    artistName: string;
    instrumentName: string;
    additionalInfo: string;
    /** Suggestions from the presets already in the library. */
    artistSuggestions?: string[];
    instrumentSuggestions?: string[];
  }

  let {
    songName = $bindable(),
    artistName = $bindable(),
    instrumentName = $bindable(),
    additionalInfo = $bindable(),
    artistSuggestions = [],
    instrumentSuggestions = [],
  }: Props = $props();
</script>

<div class="tone-form">
  <div class="field">
    <label for="song">Song Name *</label>
    <input
      id="song"
      class="ctl"
      bind:value={songName}
      type="text"
      placeholder="e.g. Enter Sandman"
    />
  </div>

  <div class="field">
    <label for="artist">Artist Name</label>
    <input
      id="artist"
      class="ctl"
      bind:value={artistName}
      type="text"
      placeholder="e.g. Metallica"
      list="artist-suggestions"
      autocomplete="off"
    />
    <datalist id="artist-suggestions">
      {#each artistSuggestions as suggestion (suggestion)}
        <option value={suggestion}></option>
      {/each}
    </datalist>
  </div>

  <div class="field field--wide">
    <label for="instrument">Instrument Name *</label>
    <input
      id="instrument"
      class="ctl"
      bind:value={instrumentName}
      type="text"
      placeholder="e.g. Electric Guitar"
      list="instrument-suggestions"
      autocomplete="off"
    />
    <datalist id="instrument-suggestions">
      {#each instrumentSuggestions as suggestion (suggestion)}
        <option value={suggestion}></option>
      {/each}
    </datalist>
  </div>

  <div class="field field--wide field--grow">
    <label for="notes">Additional Info</label>
    <textarea
      id="notes"
      class="ctl tone-notes"
      bind:value={additionalInfo}
      rows="4"
      spellcheck="false"
      placeholder="Describe tone preference, pickup position, amp character, etc."></textarea>
  </div>
</div>

<style>
  .tone-form {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px 14px;
  }
  .field--wide {
    grid-column: 1 / -1;
  }
  .field--grow {
    min-height: 0;
  }
  .tone-notes {
    min-height: 88px;
    resize: vertical;
  }
  @media (max-width: 700px) {
    .tone-form {
      grid-template-columns: 1fr;
    }
  }
</style>
