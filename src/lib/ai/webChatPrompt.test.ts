import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copyAiWebChatPrompt } from "$lib/ai/webChatPrompt";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";

const promptBuilders = vi.hoisted(() => ({
  create: vi.fn(),
  refine: vi.fn(),
}));

vi.mock("$lib/ai/generator", () => ({
  buildWebChatPrompt: promptBuilders.create,
  buildWebChatRefinePrompt: promptBuilders.refine,
}));

describe("AI web chat prompt workflow", () => {
  const writeText = vi.fn();

  beforeEach(() => {
    writeText.mockReset();
    promptBuilders.create.mockReset();
    promptBuilders.refine.mockReset();
    writeText.mockResolvedValue(undefined);
    promptBuilders.create.mockResolvedValue("create prompt");
    promptBuilders.refine.mockReturnValue("refine prompt");
    vi.stubGlobal("navigator", { clipboard: { writeText } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("requires the song and instrument for create prompts", async () => {
    const result = await copyAiWebChatPrompt({
      mode: "create",
      createInput: {
        songName: " ",
        artistName: "Artist",
        instrumentName: "Guitar",
        additionalInfo: "",
      },
      refineInput: {
        parsedBaseConfig: null,
        refinementPrompt: "",
        basePresetLabel: "Base",
      },
    });

    expect(result).toBe("⛔ Enter Song and Instrument before copying prompt");
    expect(promptBuilders.create).not.toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
  });

  it("requires a base config and a refinement instruction", async () => {
    const result = await copyAiWebChatPrompt({
      mode: "refine",
      createInput: {
        songName: "Song",
        artistName: "",
        instrumentName: "Guitar",
        additionalInfo: "",
      },
      refineInput: {
        parsedBaseConfig: DEFAULT_MG30_CONFIG,
        refinementPrompt: " ",
        basePresetLabel: "Base",
      },
    });

    expect(result).toBe(
      "⛔ Provide a valid base JSON and refinement request first",
    );
    expect(promptBuilders.refine).not.toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
  });

  it("trims create and refine inputs, copies each prompt, and returns success", async () => {
    const createResult = await copyAiWebChatPrompt({
      mode: "create",
      createInput: {
        songName: " Song ",
        artistName: " Artist ",
        instrumentName: " Guitar ",
        additionalInfo: " Notes ",
      },
      refineInput: {
        parsedBaseConfig: null,
        refinementPrompt: "",
        basePresetLabel: "Base",
      },
    });

    expect(promptBuilders.create).toHaveBeenCalledWith(
      "Song",
      "Artist",
      "Guitar",
      "Notes",
    );
    expect(writeText).toHaveBeenNthCalledWith(1, "create prompt");
    expect(createResult).toContain("Prompt copied!");

    const refineResult = await copyAiWebChatPrompt({
      mode: "refine",
      createInput: {
        songName: "",
        artistName: "",
        instrumentName: "",
        additionalInfo: "",
      },
      refineInput: {
        parsedBaseConfig: DEFAULT_MG30_CONFIG,
        refinementPrompt: " Add more clarity ",
        basePresetLabel: "Base",
      },
    });

    expect(promptBuilders.refine).toHaveBeenCalledWith(
      DEFAULT_MG30_CONFIG,
      "Add more clarity",
    );
    expect(writeText).toHaveBeenNthCalledWith(2, "refine prompt");
    expect(refineResult).toContain("Refine prompt copied!");
  });

  it("surfaces clipboard failures", async () => {
    writeText.mockRejectedValueOnce(new Error("clipboard unavailable"));

    await expect(
      copyAiWebChatPrompt({
        mode: "create",
        createInput: {
          songName: "Song",
          artistName: "",
          instrumentName: "Guitar",
          additionalInfo: "",
        },
        refineInput: {
          parsedBaseConfig: null,
          refinementPrompt: "",
          basePresetLabel: "Base",
        },
      }),
    ).rejects.toThrow("clipboard unavailable");
  });

  it("reports when the clipboard API is unavailable", async () => {
    vi.stubGlobal("navigator", {});

    await expect(
      copyAiWebChatPrompt({
        mode: "create",
        createInput: {
          songName: "Song",
          artistName: "",
          instrumentName: "Guitar",
          additionalInfo: "",
        },
        refineInput: {
          parsedBaseConfig: null,
          refinementPrompt: "",
          basePresetLabel: "Base",
        },
      }),
    ).rejects.toThrow("Clipboard API unavailable in this environment");
  });
});
