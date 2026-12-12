import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";
import { AI_REQUEST_TIMEOUT_MS, buildWebChatRefinePrompt, useOllama } from "$lib/ai/generator";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

describe("AI prompt and provider adapter", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("uses the fallback prompt when the Tauri template is unavailable", async () => {
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "get_chat_template") {
        throw new Error("template not found");
      }
      if (command === "gemini_generate") {
        return {
          response: JSON.stringify({
            ...DEFAULT_MG30_CONFIG,
            additionalInfo: "Generated notes",
          }),
        };
      }
      throw new Error(`Unexpected command: ${command}`);
    });

    const generated = await useOllama().generateConfig(" Song ", "", "Guitar", "", {
      provider: "gemini",
      geminiApiKey: " key ",
      geminiModel: " model ",
      ollamaModel: "unused",
    });

    expect(generated).toEqual({
      config: DEFAULT_MG30_CONFIG,
      additionalInfo: "Generated notes",
    });
    const [command, options] = invokeMock.mock.calls[1];
    expect(command).toBe("gemini_generate");
    expect(options.payload).toMatchObject({
      apiKey: "key",
      model: "model",
    });
    expect(options.payload.prompt).toContain("- Song:  Song ");
    expect(options.payload.prompt).toContain("- Instrument: Guitar");
  });

  it("uses the Ollama provider and rejects malformed model output", async () => {
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "get_chat_template") {
        return "Song: {song name}; Artist: {artist name}; Instrument: {instrument name}; Info: {additional information}";
      }
      if (command === "ollama_generate") {
        return { response: "not JSON" };
      }
      throw new Error(`Unexpected command: ${command}`);
    });

    await expect(
      useOllama().generateConfig("Song", "Artist", "Bass", "", {
        provider: "ollama",
        geminiApiKey: "",
        geminiModel: "",
        ollamaModel: "local",
      }),
    ).rejects.toThrow("AI response did not contain a valid JSON object");

    expect(invokeMock).toHaveBeenLastCalledWith(
      "ollama_generate",
      expect.objectContaining({
        payload: expect.objectContaining({ model: "local" }),
      }),
    );
  });

  it("includes the current patch and refinement request in web prompts", () => {
    const prompt = buildWebChatRefinePrompt(DEFAULT_MG30_CONFIG, "More chorus");

    expect(prompt).toContain("CURRENT_PRESET_JSON:");
    expect(prompt).toContain('"name": "starlift"');
    expect(prompt).toContain("REFINEMENT_REQUEST: More chorus");
  });

  it("gives up on a provider that never answers", async () => {
    vi.useFakeTimers();
    try {
      invokeMock.mockImplementation(async (command: string) => {
        if (command === "get_chat_template") return "template";
        return new Promise(() => {
          /* never settles, like a stalled provider */
        });
      });

      const pending = useOllama().generateConfig("Song", "", "Guitar", "", {
        provider: "ollama",
        geminiApiKey: "",
        geminiModel: "",
        ollamaModel: "local",
      });
      const assertion = expect(pending).rejects.toThrow(
        `did not answer within ${Math.round(AI_REQUEST_TIMEOUT_MS / 1000)} seconds`,
      );

      // Let the prompt build and the provider call start, then run out the clock.
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(AI_REQUEST_TIMEOUT_MS);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });
});
