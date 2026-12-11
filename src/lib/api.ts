import { invoke } from "@tauri-apps/api/core";

export interface NativeMidiPorts {
  inputs: string[];
  outputs: string[];
}

export interface NativeMidiConnectResult extends NativeMidiPorts {
  connected: boolean;
  selectedOutput: string | null;
}

export const api = {
  midi: {
    list: () => invoke<NativeMidiPorts>("midi_list"),
    connect: (targetName: string) =>
      invoke<NativeMidiConnectResult>("midi_connect", { targetName }),
    send: (data: number[]) => invoke<void>("midi_send", { data }),
  },
  ollama: {
    generate: (payload: {
      model: string;
      prompt: string;
      stream?: boolean;
      format?: "json";
    }) => invoke<{ response: string }>("ollama_generate", { payload }),
  },
  gemini: {
    generate: (payload: { apiKey: string; model: string; prompt: string }) =>
      invoke<{ response: string }>("gemini_generate", { payload }),
  },
  ai: {
    getChatTemplate: () => invoke<string>("get_chat_template"),
    getChatReasoningTemplate: () =>
      invoke<string>("get_chat_reasoning_template"),
  },
};
