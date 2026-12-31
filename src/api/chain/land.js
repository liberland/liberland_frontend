/**
 * The land registry. A plot is an NFT whose metadata holds its borders.
 */
import { web3FromAddress } from '@polkadot/extension-dapp';
import { getApi } from './connection';

// SCALE, the chain's encoding, doesn't support floats. Coordinates are stored as whole numbers with
// seven decimal places, which is about a centimetre.
const COORDINATE_SCALE = 10000000;

/** Reads a plot. Throws if there is no metadata for this item. */
export const getLandNFTMetadataJson = async (collection_id, nft_id) => {
  const api = await getApi();
  const result = await api.query.nfts.itemMetadataOf(collection_id, nft_id);
  const metadata = api.createType('LandMetadata', result.unwrap().data).toJSON();
  return {
    ...metadata,
    demarcation: metadata.demarcation.map(({ lat, long }) => ({
      lat: lat / COORDINATE_SCALE,
      long: long / COORDINATE_SCALE,
    })),
  };
};

/**
 * Saves the borders of a plot in the name of the Metaverse Land Registry Office.
 *
 * The chain refuses data that makes no sense: a plot outside Liberland, lines that cross each other
 * or fewer than three points.
 *
 * Does not wait for the result. Success and failure are only written to the console.
 *
 * @param metadata for example `{ type: 'test', status: 'test', demarcation: [
 *   { lat: 45.7723532, long: 18.8870918 },
 *   { lat: 45.7721717, long: 18.8871917 },
 *   { lat: 45.7723330, long: 18.8877504 },
 * ] }`
 */
export const setLandNFTMetadata = async (collection_id, nft_id, metadata, walletAddress) => {
  const injector = await web3FromAddress(walletAddress);
  const api = await getApi();

  const scaleEncoded = api.createType('LandMetadata', {
    ...metadata,
    demarcation: metadata.demarcation.map(({ lat, long }) => ({
      lat: parseInt(lat * COORDINATE_SCALE),
      long: parseInt(long * COORDINATE_SCALE),
    })),
  }).toHex();

  const officeExtrinsic = api.tx.metaverseLandRegistryOffice.execute(
    api.tx.nfts.setMetadata(collection_id, nft_id, scaleEncoded),
  );
  officeExtrinsic.signAndSend(walletAddress, { signer: injector.signer, withSignedTransaction: true }, ({ status }) => {
    if (status.isInBlock) {
      // eslint-disable-next-line no-console
      console.log(`Completed REQUEST COMPANY REGISTRATION at block hash #${status.asInBlock.toString()}`);
    }
  }).catch((error) => {
    // eslint-disable-next-line no-console
    console.error(':( transaction EDIT METADATA failed', error);
  });
};
