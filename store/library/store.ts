"use client";
// Библиотека целиком: состояние и действия, собранные из соседних файлов.
import { create } from "zustand";
import { emptyLibraryData } from "@/lib/defaults";
import { type LibState } from "./types";
import { makeCore } from "./core";
import { makeCloud } from "./cloudSide";
import { openActions } from "./open";
import { importActions, makeLoose } from "./import";
import { dataActions } from "./data";
import { trackActions } from "./tracks";
import { textActions } from "./texts";

export const useLibrary = create<LibState>((set, get) => {
  const core = makeCore(set, get);
  const side = makeCloud(core);
  const loose = makeLoose(core);
  return {
    status: "init",
    kind: null,
    root: null,
    pendingRoot: null,
    tracks: [],
    byId: {},
    data: emptyLibraryData(),
    progress: null,
    importing: null,
    loose: null,
    leftovers: null,
    isAdmin: false,
    version: 0,
    canEdit: () => !core.guest(),
    ...openActions(core, side, loose.checkLoose),
    ...importActions(core, loose),
    ...dataActions(core, side),
    ...trackActions(core, side),
    ...textActions(core),
  };
});
