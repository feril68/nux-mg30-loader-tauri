// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { mount, unmount } from "svelte";
import BlockEditorDrawer from "./BlockEditorDrawer.svelte";
import type { MG30FullConfig } from "$lib/mg30/types/mg30";

describe("BlockEditorDrawer", () => {
  let target: HTMLDivElement;
  let cleanup: (() => void) | undefined;

  afterEach(() => {
    cleanup?.();
    target?.remove();
    cleanup = undefined;
  });

  it("renders the active model and sends model, swap, and slider interactions", () => {
    target = document.createElement("div");
    document.body.append(target);

    const onModelChange = vi.fn();
    const onSwapToggle = vi.fn();
    const onBypassToggle = vi.fn();
    const onSliderInput = vi.fn();
    const onSliderCommit = vi.fn();
    const config: MG30FullConfig = {
      compressor: {
        name: "kComp",
        parameter: { sustain: 50, level: 50, clipping: 50 },
      },
    };

    const component = mount(BlockEditorDrawer, {
      target,
      props: {
        block: "compressor",
        config,
        isConnected: true,
        isLiveCCEnabled: true,
        onClose: vi.fn(),
        onModelChange,
        onSwapToggle,
        onBypassToggle,
        onIrMicChange: vi.fn(),
        onSliderInput,
        onSliderCommit,
      },
    });
    cleanup = () => unmount(component);

    expect(target.textContent).toContain("LIVE CC");
    expect(target.querySelectorAll('input[type="range"]')).toHaveLength(3);

    const modelSelect = target.querySelector("select");
    expect(modelSelect).not.toBeNull();
    modelSelect!.value = "roseComp";
    modelSelect!.dispatchEvent(new Event("change", { bubbles: true }));
    expect(onModelChange).toHaveBeenCalledWith("compressor", "roseComp");

    const swapToggle = target.querySelector('input[type="checkbox"]') as HTMLInputElement;
    swapToggle.checked = true;
    swapToggle.dispatchEvent(new Event("change", { bubbles: true }));
    expect(onSwapToggle).toHaveBeenCalledWith("compressor", true);

    const bypassButton = target.querySelector('[data-testid="block-bypass-toggle"]') as HTMLElement;
    bypassButton.click();
    expect(onBypassToggle).toHaveBeenCalledWith("compressor", true);

    const firstSlider = target.querySelector('input[type="range"]') as HTMLInputElement;
    firstSlider.value = "73";
    firstSlider.dispatchEvent(new Event("input", { bubbles: true }));
    expect(onSliderInput).toHaveBeenCalledWith("compressor", "sustain", 73);
    firstSlider.dispatchEvent(new Event("change", { bubbles: true }));
    expect(onSliderCommit).toHaveBeenCalledOnce();
  });

  it("shows IR mic controls for mic-enabled cabinets and reports offline state", () => {
    target = document.createElement("div");
    document.body.append(target);

    const onIrMicChange = vi.fn();
    const component = mount(BlockEditorDrawer, {
      target,
      props: {
        block: "ir",
        config: {
          ir: {
            cabinetName: "jz120",
            micConfig: { irMicType: "s57", irMicPosition: "center" },
            cabinetParameter: { levelIr: 0, lowCut: 20, highCut: 20000 },
          },
        },
        isConnected: false,
        isLiveCCEnabled: false,
        onClose: vi.fn(),
        onModelChange: vi.fn(),
        onSwapToggle: vi.fn(),
        onBypassToggle: vi.fn(),
        onIrMicChange,
        onSliderInput: vi.fn(),
        onSliderCommit: vi.fn(),
      },
    });
    cleanup = () => unmount(component);

    expect(target.textContent).toContain("OFFLINE");
    expect(target.querySelectorAll('input[type="range"]')).toHaveLength(3);

    const micType = target.querySelector('select[aria-label="IR Mic Type"]') as HTMLSelectElement;
    micType.value = "u87";
    micType.dispatchEvent(new Event("change", { bubbles: true }));

    expect(onIrMicChange).toHaveBeenCalledWith("irMicType", "u87");
  });

  it("shows an empty state for blocks without an active model", () => {
    target = document.createElement("div");
    document.body.append(target);

    const component = mount(BlockEditorDrawer, {
      target,
      props: {
        block: "amp",
        config: { amp: {} },
        isConnected: false,
        isLiveCCEnabled: false,
        onClose: vi.fn(),
        onModelChange: vi.fn(),
        onSwapToggle: vi.fn(),
        onBypassToggle: vi.fn(),
        onIrMicChange: vi.fn(),
        onSliderInput: vi.fn(),
        onSliderCommit: vi.fn(),
      },
    });
    cleanup = () => unmount(component);

    expect(target.textContent).toContain("Block bypassed or has no adjustable knobs.");
    expect(target.querySelectorAll('input[type="range"]')).toHaveLength(0);
  });
  it("offers only real models once a block has one", () => {
    target = document.createElement("div");
    document.body.append(target);
    const component = mount(BlockEditorDrawer, {
      target,
      props: {
        block: "compressor",
        config: { compressor: { name: "kComp", parameter: { sustain: 50 } } },
        isConnected: true,
        isLiveCCEnabled: true,
        onClose: vi.fn(),
        onModelChange: vi.fn(),
        onSwapToggle: vi.fn(),
        onBypassToggle: vi.fn(),
        onIrMicChange: vi.fn(),
        onSliderInput: vi.fn(),
        onSliderCommit: vi.fn(),
      },
    });
    cleanup = () => unmount(component);

    // No "clear the model" choice: OFF is the bypass toggle, which keeps it.
    expect(target.querySelectorAll('select option[value=""]')).toHaveLength(0);
    expect(target.querySelector('[data-testid="block-bypass-toggle"]')?.textContent).toBe("ACTIVE");
  });
});
