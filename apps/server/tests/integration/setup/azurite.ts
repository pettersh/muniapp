import { randomUUID } from "node:crypto";
import { BlobServiceClient, StorageSharedKeyCredential } from "@azure/storage-blob";
import { GenericContainer, Wait, type StartedTestContainer } from "testcontainers";
import type { AzureBackupConfig } from "../../../src/config.js";

/** Azurite's published development account. The key is public and not a secret. */
export const azuriteAccount = "devstoreaccount1";
export const azuriteKey =
  "Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==";

export interface Azurite {
  endpoint: string;
  /** Creates a fresh blob container and returns the backup settings for it. */
  createContainer(): Promise<AzureBackupConfig>;
  /** Backup settings for a container that does not exist. */
  missingContainer(): AzureBackupConfig;
  service: BlobServiceClient;
  stop(): Promise<void>;
}

/** Starts Azurite (blob only) in Docker. */
export async function startAzurite(): Promise<Azurite> {
  const container: StartedTestContainer = await new GenericContainer(
    "mcr.microsoft.com/azure-storage/azurite",
  )
    .withCommand([
      "azurite-blob",
      "--blobHost",
      "0.0.0.0",
      "--skipApiVersionCheck",
      "--loose",
      "--inMemoryPersistence",
    ])
    .withExposedPorts(10000)
    .withWaitStrategy(Wait.forLogMessage(/successfully listens/))
    .start();

  const endpoint = `http://${container.getHost()}:${container.getMappedPort(10000)}/${azuriteAccount}`;
  const service = new BlobServiceClient(
    endpoint,
    new StorageSharedKeyCredential(azuriteAccount, azuriteKey),
  );
  const settings = (name: string): AzureBackupConfig => ({
    account: azuriteAccount,
    container: name,
    endpoint,
    accountKey: azuriteKey,
    clientId: undefined,
  });

  return {
    endpoint,
    service,
    createContainer: async () => {
      const name = `test-${randomUUID()}`;
      await service.getContainerClient(name).create();
      return settings(name);
    },
    missingContainer: () => settings(`missing-${randomUUID()}`),
    stop: async () => {
      await container.stop();
    },
  };
}
