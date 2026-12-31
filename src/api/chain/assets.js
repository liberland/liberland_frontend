/**
 * Assets: currencies and company shares issued on the chain besides LLD.
 */
import groupBy from 'lodash/groupBy';
import { getCompaniesByIds } from './companies';
import { getApi } from './connection';
import { submitExtrinsic } from './transactions';

// LLM is asset number 1. The app shows it separately, so most lists leave it out.
const LLM_ASSET_ID = 1;

// ---- Read ----

/** How much of one asset an address holds, or null if none. */
export const getAssetData = async (asset, address) => {
  try {
    const api = await getApi();
    const maybeData = await api.query.assets.account(asset, address);
    if (maybeData.isSome) {
      const data = maybeData.unwrapOrDefault();
      return data.balance;
    }
    return null;
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(e);
    throw e;
  }
};

/** Reads the published name out of an identity, or returns '' if there is none. */
const readDisplayName = (identity) => {
  // The name arrives as hex, "0x" followed by two digits per byte.
  const hexName = identity.toJSON()?.info?.display?.raw?.slice(2);
  return hexName ? Buffer.from(hexName, 'hex').toString('utf-8') : '';
};

/**
 * Supply and team of several assets. Team members are named where they have an identity, otherwise
 * their address is shown.
 */
export const getAssetDetails = async (ids) => {
  try {
    const api = await getApi();
    const details = (await api.query.assets.asset.multi(ids)).map((asset) => asset.toJSON());

    // One query for all names: four per asset, in the order admin, freezer, issuer, owner.
    const identities = await api.queryMulti(details.flatMap(({
      admin, freezer, issuer, owner,
    }) => [admin, freezer, issuer, owner].map((address) => [api.query.identity.identityOf, address])));
    const names = identities.map(readDisplayName);

    return details.map((detail, index) => {
      const [admin, freezer, issuer, owner] = names.slice(index * 4, index * 4 + 4);
      return {
        ...detail,
        // Large numbers arrive as hex.
        supply: detail.supply.toString().startsWith('0x')
          ? window.BigInt(detail.supply).toString()
          : detail.supply,
        identity: {
          admin: admin || detail.admin,
          freezer: freezer || detail.freezer,
          issuer: issuer || detail.issuer,
          owner: owner || detail.owner,
        },
      };
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(e);
    throw e;
  }
};

/** Adds the company behind each asset that has one. */
const addCompanies = async (api, assets) => {
  const companyIds = (await api.queryMulti(
    assets.map(({ index }) => [api.query.assets.relatedCompany, [index]]),
  )).map((companyId) => companyId.toJSON());
  const companies = groupBy(await getCompaniesByIds(companyIds), 'id');
  companyIds.forEach((companyId, index) => {
    const company = companies[companyId]?.[0];
    if (company) assets[index].company = company;
  });
};

/** Adds how much of each asset the address holds. */
const addBalances = async (api, assets, address) => {
  const balances = await api.queryMulti(
    assets.map(({ index }) => [api.query.assets.account, [index, address]]),
  );
  balances.forEach((balance, index) => {
    assets[index].balance = balance.toJSON() || '0';
  });
};

/** Marks company shares. They are the assets that only e-residents may hold. */
const addStockFlags = async (api, assets) => {
  const parameters = await api.queryMulti(
    assets.map(({ index }) => [api.query.assets.parameters, [index]]),
  );
  parameters.forEach(({ eresidencyRequired }, index) => {
    assets[index].isStock = eresidencyRequired?.valueOf() || false;
  });
};

/**
 * All assets with name, related company, the address's balance and whether they are shares.
 *
 * @param isIndexNeed true to get `{ assetId: asset }` instead of a list
 * @param isLlmNeeded true to include LLM
 */
export const getAdditionalAssets = async (address, isIndexNeed = false, isLlmNeeded = false) => {
  try {
    const api = await getApi();
    const metadataEntries = await api.query.assets.metadata.entries();
    const assets = metadataEntries
      .map(([key, metadata]) => ({
        // TODO FIXME figure out the proper types
        // The number is printed with thousands separators, "1,003".
        index: parseInt(key.toHuman()[0].replace(/,/g, '')),
        metadata: metadata.toHuman(),
      }))
      .filter(({ index }) => isLlmNeeded || index !== LLM_ASSET_ID);

    // queryMulti fails on an empty list.
    if (assets.length !== 0) {
      await addCompanies(api, assets);
      await addBalances(api, assets, address);
      await addStockFlags(api, assets);
    }

    return isIndexNeed
      ? Object.fromEntries(assets.map((asset) => [asset.index, asset]))
      : assets;
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(e);
    throw e;
  }
};

// ---- Issue and manage ----

/**
 * Creates an asset, or changes only what differs from `defaultValues`.
 *
 * Every step is a transaction of its own, so the person signs up to five times. If one fails, those
 * before it stay done.
 *
 * @param defaultValues what the asset looks like now; missing for a new one
 * @param isStock a company share, which only e-residents may hold; can be set only on creation
 */
export const createOrUpdateAsset = async ({
  id,
  name,
  symbol,
  decimals,
  minBalance,
  admin,
  issuer,
  freezer,
  owner,
  companyId,
  isCreate,
  isStock,
  defaultValues,
}) => {
  try {
    const api = await getApi();
    if (isCreate) {
      const create = await api.tx.assets.create(id, admin, minBalance);
      await submitExtrinsic(create, owner, api);
    }
    if (isStock && isCreate) {
      const params = await api.tx.assets.setParameters(id, { eresidencyRequired: true });
      await submitExtrinsic(params, owner, api);
    }
    if (defaultValues?.name !== name || defaultValues?.symbol !== symbol || defaultValues?.decimals !== decimals) {
      const setMetadata = await api.tx.assets.setMetadata(id, name, symbol, decimals);
      await submitExtrinsic(setMetadata, owner, api);
    }
    if (defaultValues?.issuer !== issuer || defaultValues?.admin !== admin || defaultValues?.freezer !== freezer) {
      const setTeam = await api.tx.assets.setTeam(id, issuer, admin, freezer);
      await submitExtrinsic(setTeam, owner, api);
    }
    if (defaultValues?.companyId !== companyId) {
      const setCompanyId = await api.tx.assets.setRelatedCompany(id, companyId);
      await submitExtrinsic(setCompanyId, owner, api);
    }
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(e);
    throw e;
  }
};

/** Issues more of an asset to the beneficiary. */
export const mintAsset = async ({
  id,
  beneficiary,
  amount,
  owner,
}) => {
  try {
    const api = await getApi();
    const mint = await api.tx.assets.mint(id, beneficiary, amount);
    await submitExtrinsic(mint, owner, api);
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(e);
    throw e;
  }
};
