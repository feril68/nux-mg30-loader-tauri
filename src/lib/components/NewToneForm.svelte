<script lang="ts">
  interface Props {
    songName: string
    artistName: string
    instrumentName: string
    additionalInfo: string
  }

  let {
    songName = $bindable(),
    artistName = $bindable(),
    instrumentName = $bindable(),
    additionalInfo = $bindable()
  }: Props = $props()
</script>

<div class="field">
  <label for="song">Song Name *</label>
  <input id="song" bind:value={songName} type="text" placeholder="e.g. Enter Sandman" />
</div>

<div class="field">
  <label for="artist">Artist Name</label>
  <input id="artist" bind:value={artistName} type="text" placeholder="e.g. Metallica" />
</div>

<div class="field">
  <label for="instrument">Instrument Name *</label>
  <input id="instrument" bind:value={instrumentName} type="text" placeholder="e.g. Electric Guitar" />
</div>

<div class="field field-textarea">
  <label for="notes">Additional Info</label>
  <textarea
    id="notes"
    bind:value={additionalInfo}
    rows="4"
    spellcheck="false"
    placeholder="Describe tone preference, pickup position, amp character, etc."
  ></textarea>
</div>

<style>
  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .field-textarea {
    flex: 1;
    min-height: 0;
  }
  label {
    color: #d4d4d4;
    font-size: 0.84rem;
  }
  input,
  textarea {
    width: 100%;
    background: #1e1e1e;
    color: #d4d4d4;
    border: 1px solid #333;
    border-radius: 8px;
    padding: 10px 12px;
    box-sizing: border-box;
    outline: none;
  }
  textarea {
    min-height: 76px;
    resize: none;
  }
  input:focus,
  textarea:focus {
    border-color: #00ff9d;
  }
</style>