import { Layer, Stream } from "effect";
import { Component } from "effect/ui";
import { HouseholdConnection } from "#household-changes/services/household-changes";
import { AppShellNoDeps } from "#components/app-shell/app-shell";
import { wallIdleReturnLayer } from "#components/app-shell/wall-idle-return";

export const FixtureAppShell = AppShellNoDeps.pipe(
  Component.provide([wallIdleReturnLayer, Layer.succeed(HouseholdConnection, Stream.never)]),
);
