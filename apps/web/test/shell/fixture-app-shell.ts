import { Layer, Stream } from "effect";
import { Component } from "effect/ui";
import { HouseholdConnection } from "../../src/services/household-changes.ts";
import { AppShellNoDeps } from "../../src/shell/app-shell.ts";
import { wallIdleReturnLayer } from "../../src/shell/wall-idle-return.ts";

/** The app shell with a household connection that stays quiet and needs no server. */
export const FixtureAppShell = AppShellNoDeps.pipe(
  Component.provide([wallIdleReturnLayer, Layer.succeed(HouseholdConnection, Stream.never)]),
);
