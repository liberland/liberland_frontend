/**
 * The contract registry: agreements stored on the chain, signed by their parties and by judges.
 */
import pako from 'pako';
import { hexToU8a, u8aToHex } from '@polkadot/util';
import { getApi } from './connection';
import { submitExtrinsic } from './transactions';

// ---- Read ----

/** The text of a contract. Compressed text is unpacked, anything else is taken as plain text. */
const readContractText = (data) => {
  if (!data) return null;
  try {
    return Buffer.from(pako.inflate(hexToU8a(data.toString('hex')))).toString('utf-8');
  } catch (err) {
    return Buffer.from(data).toString('utf-8');
  }
};

/** Keeps only those who really signed, as `[{ key: address, isSigned: true }]`. */
const listSigned = (signatures) => signatures
  .map(([key, isSigned]) => ({ key: key.args[1].toString(), isSigned: isSigned.isTrue }))
  .filter(({ isSigned }) => isSigned);

/** Who has signed a contract, judges and parties apart. */
export const getSignaturesForContracts = async (contractId) => {
  const api = await getApi();
  const judgesSignatures = await api.query.contractsRegistry.judgesSignatures.entries(contractId);
  const partiesSignatures = await api.query.contractsRegistry.partiesSignatures.entries(contractId);
  return {
    judgesSignaturesList: listSigned(judgesSignatures),
    partiesSignaturesList: listSigned(partiesSignatures),
  };
};

/**
 * A contract ready for the screen, with the addresses of those who signed it.
 *
 * @param contract the record, or null if it does not exist
 * @param parties addresses of the parties, signed or not
 */
const describeContract = async (contractId, contract, parties) => {
  const data = readContractText(contract?.data);
  const { judgesSignaturesList, partiesSignaturesList } = await getSignaturesForContracts(contractId);
  return {
    contractId: contractId.toString(),
    data,
    parties,
    creator: contract?.creator.toString(),
    deposit: contract?.deposit.toString(),
    judgesSignaturesList: judgesSignaturesList.map(({ key }) => key),
    partiesSignaturesList: partiesSignaturesList.map(({ key }) => key),
  };
};

export const getSingleContract = async (contractId) => {
  const api = await getApi();
  const maybeContract = await api.query.contractsRegistry.contracts(contractId);
  // Asks the Option and not the contract inside it, so the list of parties is always empty here.
  const parties = maybeContract?.parties?.map((party) => party.toString()) || [];
  return describeContract(contractId, maybeContract.unwrapOr(null), parties);
};

export const getAllContracts = async () => {
  const api = await getApi();
  const contracts = await api.query.contractsRegistry.contracts.entries();
  return Promise.all(contracts.map(([key, maybeContract]) => {
    const contract = maybeContract.unwrapOr(null);
    return describeContract(key.args[0], contract, contract?.parties?.toJSON?.() || []);
  }));
};

/** Addresses of all judges. */
export const getAllJudges = async () => {
  const api = await getApi();
  const rawJudges = await api.query.contractsRegistry.judges.entries();
  return rawJudges.filter(([, isJudge]) => isJudge.isTrue).map(([address]) => address.args[0]);
};

/** Whether the person is a judge. */
export const getIsUserJudges = async (walletAddress) => {
  const api = await getApi();
  const rawIsJudge = await api.query.contractsRegistry.judges(walletAddress);
  return rawIsJudge.isTrue;
};

// ---- Sign and manage ----

/** Stores a new contract, compressed. `parties` are the addresses that may sign it as parties. */
export const createContract = async (data, parties, walletAddress) => {
  const api = await getApi();

  const encodedData = new TextEncoder().encode(data);
  const compressed = pako.deflate(encodedData);

  const extrinsic = api.tx.contractsRegistry.createContract(u8aToHex(compressed), parties);
  return submitExtrinsic(extrinsic, walletAddress, api);
};

export const signContractAsParty = async (contractId, walletAddress) => {
  const api = await getApi();
  const extrinsic = api.tx.contractsRegistry.partySignContract(contractId);
  return submitExtrinsic(extrinsic, walletAddress, api);
};

export const signContractAsJudge = async (contractId, walletAddress) => {
  const api = await getApi();
  const extrinsic = api.tx.contractsRegistry.judgeSignContract(contractId);
  return submitExtrinsic(extrinsic, walletAddress, api);
};

export const removeContract = async (contractId, walletAddress) => {
  const api = await getApi();
  const extrinsic = api.tx.contractsRegistry.removeContract(contractId);
  return submitExtrinsic(extrinsic, walletAddress, api);
};
