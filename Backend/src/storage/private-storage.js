const { S3Client } = require('@aws-sdk/client-s3');
const { getStorageConfig } = require('../config');

let client;

function storageClient() {
  if (!client) {
    const config = getStorageConfig();
    client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: config.forcePathStyle,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
  }
  return client;
}

module.exports = { storageClient };
