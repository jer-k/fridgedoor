import { RuleTester } from "oxlint/plugins-dev";

import { noPackageUiImportsRule } from "./no-package-ui-imports.ts";

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

const feature = "apps/web/src/tasks/board.ts";

const error = { messageId: "packageUi" };

tester.run("fridgedoor/no-package-ui-imports", noPackageUiImportsRule, {
  valid: [
    { filename: feature, code: "export const task = 0;" },
    {
      filename: feature,
      code: "import { reorder } from '../../../../packages/components/src/dnd/index.ts';",
    },
    {
      filename: feature,
      code: "import * as geometry from '../../../../packages/components/src/dnd/geometry.ts';",
    },
    {
      filename: feature,
      code: "import type { Calendar } from '../../../../packages/calendar/src/model.ts';",
    },
    {
      filename: "apps/web/src/components/calendar/month.ts",
      code: "import { MonthGrid } from '../../../../../packages/calendar/src/ui/month.ts';",
    },
    {
      filename: feature,
      code: "import { reorder, Placement, type Drop, moveBetween as move } from '@fridgedoor/components/dnd';",
    },
    {
      filename: feature,
      code: "import { reorder as DragArea } from '@fridgedoor/components/dnd';",
    },
    {
      filename: feature,
      code: "import { Calendar } from '@fridgedoor/calendar/model'; import '@fridgedoor/calendar/paging'; import '@fridgedoor/calendar/layout';",
    },
    {
      filename: "/repo/apps/web/src/components/calendar/month.ts",
      code: "import { MonthGrid } from '@fridgedoor/calendar/ui/month';",
    },
    {
      filename: "apps/web/test/tasks/board.cases.ts",
      code: "import { DragArea } from '@fridgedoor/components/dnd';",
    },
  ],
  invalid: [
    "import { Pager } from '../../../../packages/components/src/pager.ts';",
    "import '../../../../packages/components/src/carousel/../carousel/base.css?inline';",
    "export { Lightbox } from '../../../../packages/components/src/lightbox.ts';",
    "import '../../../../packages/calendar/src/ui/default.css';",
    "import('../../../../packages/calendar/src/ui/agenda.ts');",
    "import { DragArea } from '../../../../packages/components/src/dnd';",
    "import { DragArea } from '../../../../packages/components/src/dnd/drag-area.ts';",
    "export * from '../../../../packages/components/src/dnd/index.ts';",
    "import { DragArea as Area, reorder } from '@fridgedoor/components/dnd';",
    "import * as dnd from '@fridgedoor/components/dnd';",
    "import { Pager } from '@fridgedoor/components/pager';",
    "import '@fridgedoor/components/carousel/default.css';",
    "import { Lightbox } from '@fridgedoor/components/lightbox';",
    "import { Agenda } from '@fridgedoor/calendar/ui';",
    "import type { MonthGridProps } from '@fridgedoor/calendar/ui/month';",
    "import('@fridgedoor/calendar/ui/time-grid');",
    "type Props = import('@fridgedoor/calendar/ui/month').MonthGridProps;",
    "import(`@fridgedoor/components/carousel`);",
    "export * from '@fridgedoor/components/dnd';",
    "export { DragArea as Board } from '@fridgedoor/components/dnd';",
  ].map((code) => ({ code, filename: feature, errors: [error] })),
});
