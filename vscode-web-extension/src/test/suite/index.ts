declare const require: {
  (id: string): unknown;
  context(directory: string, useSubdirectories: boolean, regExp: RegExp): {
    keys(): string[];
    (key: string): unknown;
  };
};

require('mocha/mocha');

declare const mocha: {
  setup(options: { ui: string; reporter?: unknown }): void;
  run(callback: (failures: number) => void): void;
};

export function run(): Promise<void> {
  return new Promise((resolve, reject) => {
    mocha.setup({ ui: 'tdd', reporter: undefined });
    const importAll = (context: ReturnType<typeof require.context>) =>
      context.keys().forEach((key) => context(key));
    importAll(require.context('.', true, /\.test$/));
    try {
      mocha.run((failures) => {
        if (failures > 0) reject(new Error(`${failures} web-extension tests failed`));
        else resolve();
      });
    } catch (error) {
      reject(error);
    }
  });
}
