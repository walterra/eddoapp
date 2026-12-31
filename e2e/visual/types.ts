export interface VisualScreen {
  name: string;
  path: string;
}

export interface VisualTestRun {
  testId: string;
  file: string;
  title: string;
  project: string;
  retry: number;
  status: string;
  screens: VisualScreen[];
  captureError?: string;
}

export interface VisualManifest {
  version: 1;
  tests: VisualTestRun[];
}

export interface VisualTestResult {
  testId: string;
  file: string;
  title: string;
  status:
    'passed' | 'different' | 'missing-baseline' | 'removed-test' | 'test-failed' | 'no-screens';
  differentPixels?: number;
  totalPixels?: number;
  percentDifferent?: number;
  baseline?: string;
  current?: string;
  diff?: string;
  message?: string;
}

export interface VisualReport {
  version: 1;
  mode: 'compare' | 'update';
  summary: {
    passed: number;
    different: number;
    missingBaseline: number;
    removedTests: number;
    failedTests: number;
    noScreens: number;
  };
  tests: VisualTestResult[];
}
