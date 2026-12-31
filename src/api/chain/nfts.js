/**
 * NFTs: unique items grouped in collections. The chain holds the owner and the price; the picture
 * and the description usually lie on IPFS, a public file network.
 */
import { getApi } from './connection';
import { submitExtrinsic } from './transactions';

const decoder = new TextDecoder();

// ---- Metadata ----

/** Metadata stored on the chain itself. Plain text is taken as the name. */
const parseMetadata = (data) => {
  const text = decoder.decode(data);
  try {
    return JSON.parse(text);
  } catch (e) {
    return { name: text };
  }
};

/**
 * Follows a link to IPFS.
 *
 * Text that is not an `ipfs://` link is read as the metadata itself.
 *
 * @param json true to return the content of the file, false for the response with its web address
 * @returns null if anything fails; an NFT without a picture is still worth showing
 */
const fetchFromIpfs = async (link, json = true) => {
  try {
    if (!link.startsWith('ipfs://')) return JSON.parse(link);

    const ipfsHash = link.split('/').pop();
    // Browsers cannot open ipfs:// links, so the file is fetched through a web gateway.
    const response = await fetch(`https://${process.env.REACT_APP_PINATA_GATEWAY}/ipfs/${ipfsHash}`, {
      method: 'GET',
    });
    if (!response.ok) {
      throw new Error(`Failed to fetch IPFS data: ${response.status} ${response.statusText}`);
    }
    return json ? await response.json() : response;
  } catch (error) {
    return null;
  }
};

/** Metadata of the given items and of the collection of each, in the same order. */
const readMetadata = async (api, collectionIds, nftIds) => {
  const unwrapAll = (options) => options.map((option) => (option.isNone ? null : option.unwrap()));
  const [collections, items] = await Promise.all([
    api.query.nfts.collectionMetadataOf.multi(collectionIds),
    api.query.nfts.itemMetadataOf.multi(collectionIds.map((id, index) => [id, nftIds[index]])),
  ]);
  return { collections: unwrapAll(collections), items: unwrapAll(items) };
};

/** Description, picture and price of one item. The price is null if it is not for sale. */
const describeItem = async (api, collectionId, nftId, metadata) => {
  const description = metadata ? await fetchFromIpfs(decoder.decode(metadata.data)) : null;
  const imageUrl = description?.image || description?.imageUrl;
  const image = imageUrl ? await fetchFromIpfs(imageUrl, false) : null;

  const maybePrice = await api.query.nfts.itemPriceOf(collectionId, nftId);
  const itemPrice = maybePrice.isNone ? null : maybePrice.unwrap()[0].toString();
  return { ...description, image: image?.url || imageUrl, itemPrice };
};

// ---- Read ----

/** Collection and number of every item an address owns, as two lists in the same order. */
const readOwnedIds = async (api, address) => {
  const owned = await api.query.nfts.account.entries(address);
  return {
    collectionIds: owned.map(([key]) => key.args[1].toString()),
    nftIds: owned.map(([key]) => key.args[2].toString()),
  };
};

/**
 * Every NFT on the chain.
 *
 * `isUserNft` compares the collection and the number separately. Someone who owns 1/1 and 2/3 is
 * therefore shown as the owner of 1/3 too.
 *
 * @param onlyForSale true to leave out items without a price
 */
export const getAllNfts = async (walletAddress, onlyForSale) => {
  const api = await getApi();
  const nftEntries = await api.query.nfts.item.entries();
  const collectionIds = nftEntries.map(([key]) => key.args[0].toString());
  const nftIds = nftEntries.map(([key]) => key.args[1].toString());

  const owned = await readOwnedIds(api, walletAddress);
  const { collections, items } = await readMetadata(api, collectionIds, nftIds);

  const nfts = await Promise.all(nftIds.map(async (nftId, index) => {
    const collectionId = collectionIds[index];
    const itemMetadata = await describeItem(api, collectionId, nftId, items[index]);
    if (onlyForSale && !itemMetadata.itemPrice) return null;

    return {
      collectionId,
      nftId,
      isUserNft: owned.collectionIds.includes(collectionId) && owned.nftIds.includes(nftId),
      collectionMetadata: {
        // The chain has no such field, so this is empty. `getUserNfts` reads the name from `data`.
        name: collections[index]?.name?.toString(),
      },
      itemMetadata,
    };
  }));
  return nfts.filter(Boolean);
};

/** NFTs of one person. */
export const getUserNfts = async (walletAddress) => {
  const api = await getApi();
  const { collectionIds, nftIds } = await readOwnedIds(api, walletAddress);
  const { collections, items } = await readMetadata(api, collectionIds, nftIds);

  return Promise.all(nftIds.map(async (nftId, index) => ({
    collectionId: collectionIds[index],
    nftId,
    collectionMetadata: {
      name: collections[index] ? parseMetadata(collections[index].data)?.name : undefined,
    },
    itemMetadata: await describeItem(api, collectionIds[index], nftId, items[index]),
  })));
};

/** Collections a person owns. */
export async function getUserCollection(walletAddress) {
  const api = await getApi();

  const collectionKeys = await api.query.nfts.collectionAccount.keys(walletAddress);

  const collections = collectionKeys.map(({ args: [address, collectionId] }) => ({
    address: address.toString(),
    collectionId: collectionId.toNumber(),
  }));

  return collections;
}

// ---- Create ----

export async function createCollectionNfts(admin, config, walletAddress) {
  const api = await getApi();
  const extrinsic = api.tx.nfts.create(admin, config);
  return submitExtrinsic(extrinsic, walletAddress, api);
}

export async function mintNFT(collectionId, itemId, mintTo, walletAddress) {
  const api = await getApi();
  const extrinsic = api.tx.nfts.mint(collectionId, itemId, mintTo, null);
  return submitExtrinsic(extrinsic, walletAddress, api);
}

/** Points an item to its description on IPFS, given by the CID (address) of the file. */
export async function setMetadataNFT(collectionId, itemId, metadataCID, walletAddress) {
  const api = await getApi();
  const metadata = `ipfs://${metadataCID}`;
  const extrinsic = api.tx.nfts.setMetadata(collectionId, itemId, metadata);
  return submitExtrinsic(extrinsic, walletAddress, api);
}

/** Adds one named value to an item. */
export async function setAttributes(collectionId, itemId, namespace, key, value, walletAddress) {
  const api = await getApi();
  const extrinsic = api.tx.nfts.setAttribute(collectionId, itemId, namespace, key, value);
  return submitExtrinsic(extrinsic, walletAddress, api);
}

export async function destroyNFT(collectionId, itemId, walletAddress) {
  const api = await getApi();
  const extrinsic = api.tx.nfts.burn(collectionId, itemId);
  return submitExtrinsic(extrinsic, walletAddress, api);
}

// ---- Trade ----

/** Offers an item for sale to anyone; the empty buyer means it is not reserved for one address. */
export async function sellNFT(collectionId, itemId, price, walletAddress) {
  const api = await getApi();
  const buyer = api.createType('Option<MultiAddress>', null);
  const extrinsic = api.tx.nfts.setPrice(collectionId, itemId, price, buyer);
  return submitExtrinsic(extrinsic, walletAddress, api);
}

/** Buys an item at the given price. */
export async function bidNFT(collectionId, itemId, bidPrice, walletAddress) {
  const api = await getApi();
  const extrinsic = api.tx.nfts.buyItem(collectionId, itemId, bidPrice);
  return submitExtrinsic(extrinsic, walletAddress, api);
}

export async function transferNFT(collectionId, itemId, newOwner, walletAddress) {
  const api = await getApi();
  const extrinsic = api.tx.nfts.transfer(collectionId, itemId, newOwner);
  return submitExtrinsic(extrinsic, walletAddress, api);
}
