// Writes what reference-cases.mjs judges. The built-in JSON report calls a
// failing `it.fails` case passed and does not say that the failure was expected.
import { writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { reports } from './reference-cases.mjs';

export default class ReferenceReporter {
  onTestRunEnd(modules) {
    const results = modules.flatMap((module) =>
      [...module.children.allTests()].map((test) => ({
        file: relative(process.cwd(), module.moduleId),
        name: test.fullName,
        state: test.result().state,
        expectedFailure: Boolean(test.options.fails),
      })),
    );
    writeFileSync(reports.vitest, JSON.stringify(results));
  }
}
