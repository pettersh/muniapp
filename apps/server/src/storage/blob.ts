import { DefaultAzureCredential } from "@azure/identity";
import {
  BlobServiceClient,
  StorageSharedKeyCredential,
  type ContainerClient,
} from "@azure/storage-blob";
import type { AzureBackupConfig } from "../config.js";

/**
 * The blob client for the backup container. In Azure it signs in with the app's user-assigned
 * managed identity. A shared key is used only with Azurite, where it is public.
 */
export function createBlobServiceClient(config: AzureBackupConfig): BlobServiceClient {
  const credential = config.accountKey
    ? new StorageSharedKeyCredential(config.account, config.accountKey)
    : new DefaultAzureCredential(
        config.clientId ? { managedIdentityClientId: config.clientId } : undefined,
      );
  // A few quick retries: an unreachable backup must stop the start, not stall it (FR-015).
  return new BlobServiceClient(config.endpoint, credential, {
    retryOptions: {
      maxTries: 4,
      retryDelayInMs: 500,
      maxRetryDelayInMs: 4_000,
      tryTimeoutInMs: 15_000,
    },
  });
}

export function createContainerClient(config: AzureBackupConfig): ContainerClient {
  return createBlobServiceClient(config).getContainerClient(config.container);
}
