import { describe, expect, it } from "vitest";
import {
  buildCommitFrame,
  buildReadFrame,
  buildWriteFrame,
  createFrameAssembler,
  matchesReply,
  replyAddress,
  replyPayload,
} from "$lib/mg30/presetTransfer";

describe("preset transfer frames", () => {
  it("builds the read frame the doc describes", () => {
    expect(buildReadFrame(0x0c, 3, 1)).toEqual([
      0xf0, 0x43, 0x58, 0x70, 0x0c, 0x00, 3, 1, 0, 0, 0, 0, 0, 0, 0xf7,
    ]);
  });

  it("builds the write frame with the payload verbatim", () => {
    expect(buildWriteFrame(0x0b, 7, 2, [1, 2, 3])).toEqual([
      0xf0, 0x43, 0x58, 0x70, 0x0b, 0x01, 7, 2, 1, 2, 3, 0xf7,
    ]);
  });

  it("builds the commit frame with the slot repeated", () => {
    expect(buildCommitFrame(0x07, 7)).toEqual([
      0xf0, 0x43, 0x58, 0x70, 0x07, 0x01, 7, 7, 0, 0, 0, 0, 0, 0, 0xf7,
    ]);
  });

  it("reassembles frames split across messages", () => {
    const assembler = createFrameAssembler();

    expect(assembler.push([0xf0, 0x43])).toEqual([]);
    expect(assembler.push([0x58, 0x70, 0x0c, 0x02, 3, 1, 9, 9])).toEqual([]);
    expect(assembler.push([0xf7, 0xb0, 0x18, 0x40])).toEqual([
      [0xf0, 0x43, 0x58, 0x70, 0x0c, 0x02, 3, 1, 9, 9, 0xf7],
    ]);
    expect(assembler.push([0xf7])).toEqual([]);
  });

  it("matches only a reply for the requested command and operation", () => {
    const reply = [0xf0, 0x43, 0x58, 0x70, 0x0c, 0x02, 3, 1, 0xf7];

    expect(matchesReply(reply, 0x0c, 0x02)).toBe(true);
    expect(matchesReply(reply, 0x0b, 0x02)).toBe(false);
    expect(matchesReply(reply, 0x0c, 0x03)).toBe(false);
  });

  it("reads the address and payload out of a reply", () => {
    const reply = [0xf0, 0x43, 0x58, 0x70, 0x0b, 0x02, 7, 2, 1, 2, 3, 0xf7];

    expect(replyAddress(reply)).toEqual({ program: 7, part: 2 });
    expect(replyPayload(reply)).toEqual([1, 2, 3]);
  });
});
