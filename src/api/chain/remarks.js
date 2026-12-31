/**
 * Remarks: the explanation that travels with a payment, compressed to keep the transaction small.
 */
import { hexToU8a, u8aToHex } from '@polkadot/util';
import pako from 'pako';
import { getApi } from './connection';

/** Encodes the short remark a person adds to their own transfer. Returns hex. */
export const encodeRemarkUser = async (dataToEncode) => {
  const api = await getApi();
  const data = api.createType('RemarkInfoUser', dataToEncode);
  return u8aToHex(pako.deflate(data.toU8a()));
};

/** Encodes the full remark of an official payment: category, project, supplier and so on. Returns hex. */
export const encodeRemark = async (dataToEncode) => {
  const api = await getApi();
  const data = api.createType('RemarkInfo', dataToEncode);
  return u8aToHex(pako.deflate(data.toU8a()));
};

/**
 * Reads back what `encodeRemark` wrote. Throws if the bytes are not such a remark, which happens
 * because anyone may write anything there.
 *
 * @param dataToEncode the remark as it stands in the call on the chain
 */
export const decodeRemark = async (dataToEncode) => {
  const api = await getApi();
  const encodedData = dataToEncode.toHex();
  const compressedData = hexToU8a(encodedData);
  const decompressed = pako.inflate(compressedData);
  const remarkInfo = api.createType('RemarkInfo', decompressed);

  return remarkInfo;
};
