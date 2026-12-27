import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { MissingVendorAdapterError } from "../runtime/errors.js";

const requireFromModule = createRequire(import.meta.url);

type PackageBinField = Record<string, string> | string;

function resolvePackageJsonPath(packageName: string): string {
  try {
    return requireFromModule.resolve(`${packageName}/package.json`);
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as NodeJS.ErrnoException).code === "MODULE_NOT_FOUND"
    ) {
      throw new MissingVendorAdapterError(packageName);
    }
    throw error;
  }
}

function readPackageBinField(packageName: string): PackageBinField {
  const packageJsonPath = resolvePackageJsonPath(packageName);
  const packageJson = requireFromModule(packageJsonPath) as {
    bin?: PackageBinField;
  };

  if (packageJson.bin === undefined) {
    throw new Error(`Package "${packageName}" does not expose a bin entry`);
  }

  return packageJson.bin;
}

function resolveRelativeBinPath(
  packageName: string,
  binField: PackageBinField,
  binName?: string,
): string {
  if (typeof binField === "string") {
    return binField;
  }

  const resolvedBinName = binName ?? Object.keys(binField)[0];
  const relativePath = binField[resolvedBinName];

  if (relativePath === undefined) {
    throw new Error(
      `Package "${packageName}" does not expose bin "${resolvedBinName}"`,
    );
  }

  return relativePath;
}

/** Resolves an npm package binary to an absolute path. */
export function resolvePackageBin(
  packageName: string,
  binName?: string,
): string {
  const packageJsonPath = resolvePackageJsonPath(packageName);
  const relativePath = resolveRelativeBinPath(
    packageName,
    readPackageBinField(packageName),
    binName,
  );

  return join(dirname(packageJsonPath), relativePath);
}

/** Resolves a path relative to the calling module file. */
export function resolveModuleRelativePath(relativePath: string): string {
  return fileURLToPath(new URL(relativePath, import.meta.url));
}
