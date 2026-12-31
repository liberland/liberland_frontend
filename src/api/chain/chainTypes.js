/**
 * Shapes of the data that Liberland's chain stores as raw bytes, and of the calls it offers on top
 * of the standard ones. Polkadot.js cannot learn these from the chain itself.
 *
 * WARNING: the order of the fields is the order of the bytes. Moving, adding or removing a field
 * makes every record already stored on the chain unreadable.
 */

export const CHAIN_TYPES = {
  // A currency on the exchange: LLD (Native) or any other asset by its number.
  NativeOrAssetId: {
    _enum: {
      Native: null,
      Asset: 'u32',
    },
  },
  Coords: {
    lat: 'u64',
    long: 'u64',
  },
  // One plot of land. The corners are whole numbers, see COORDINATE_SCALE in land.js.
  LandMetadata: {
    demarcation: 'BoundedVec<Coords, u32>',
    type: 'Text',
    status: 'Text',
  },
  // Text that may be encrypted, so that personal details can sit on a public chain.
  Encryptable: {
    value: 'Text',
    isEncrypted: 'bool',
  },
  BrandName: {
    name: 'Encryptable',
  },
  Contact: {
    contact: 'Encryptable',
  },
  OnlineAddress: {
    description: 'Encryptable',
    url: 'Encryptable',
  },
  PhysicalAddress: {
    description: 'Encryptable',
    street: 'Encryptable',
    city: 'Encryptable',
    // Subdivision - state/province/emirate/oblast/etc
    subdivision: 'Encryptable',
    postalCode: 'Encryptable',
    country: 'Encryptable', // FIXME enum?
  },
  Person: {
    walletAddress: 'Encryptable',
    name: 'Encryptable',
    dob: 'Encryptable',
    passportNumber: 'Encryptable',
  },
  Principal: {
    walletAddress: 'Encryptable',
    name: 'Encryptable',
    dob: 'Encryptable',
    passportNumber: 'Encryptable',
    signingAbility: 'Encryptable', // FIXME enum
    signingAbilityConditions: 'Encryptable',
    shares: 'Encryptable', // FIXME integer?
  },
  Shareholder: {
    walletAddress: 'Encryptable',
    name: 'Encryptable',
    dob: 'Encryptable',
    passportNumber: 'Text',
    shares: 'Encryptable', // FIXME integer?
  },
  UBO: {
    walletAddress: 'Encryptable',
    name: 'Encryptable',
    dob: 'Encryptable',
    passportNumber: 'Encryptable',
    signingAbility: 'Encryptable', // FIXME enum
    signingAbilityConditions: 'Encryptable',
  },
  RelevantAsset: {
    assetId: 'Encryptable',
  },
  RelevantContract: {
    contractId: 'Encryptable',
  },
  // Everything a company tells the registry. Stored compressed, see companies.js.
  CompanyData: {
    name: 'Text',
    // Truthful scope of business
    purpose: 'Text',
    logoURL: 'Text',
    charterURL: 'Text',
    totalCapitalAmount: 'Text', // FIXME integer instead? Will have issues with decimals though.
    totalCapitalCurrency: 'Text', // FIXME maybe some enum?
    numberOfShares: 'Text', // FIXME integer instead? Are fractional shares supported
    valuePerShare: 'Text', // FIXME same as totalCapitalAmount probably
    // History of transfer of shares
    history: 'Text', // FIXME array of well defined structs?
    brandNames: 'Vec<BrandName>',
    onlineAddresses: 'Vec<OnlineAddress>',
    physicalAddresses: 'Vec<PhysicalAddress>',
    statutoryOrganMembers: 'Vec<Person>',
    principals: 'Vec<Principal>',
    shareholders: 'Vec<Shareholder>',
    UBOs: 'Vec<UBO>',
    relevantAssets: 'Vec<RelevantAsset>',
    relevantContracts: 'Vec<RelevantContract>',
    companyType: 'Text',
    contact: 'Vec<Contact>',
  },
  // The explanation attached to an official payment, see remarks.js.
  RemarkInfo: {
    category: 'Text',
    project: 'Text',
    supplier: 'Text',
    description: 'Text',
    finalDestination: 'Text',
    amountInUSDAtDateOfPayment: 'u64',
    date: 'u64',
    currency: 'Text',
  },
  // The explanation a person attaches to their own payment.
  RemarkInfoUser: {
    id: 'u64',
    description: 'Text',
  },
};

/** Questions the node answers without a transaction: exchange prices and pool reserves. */
export const RUNTIME_CALLS = {
  AssetConversionApi: [
    {
      methods: {
        get_reserves: {
          description: 'Get pool reserves',
          params: [
            {
              name: 'asset1',
              type: 'NativeOrAssetId',
            },
            {
              name: 'asset2',
              type: 'NativeOrAssetId',
            },
          ],
          type: 'Option<(Balance,Balance)>',
        },
        quote_price_exact_tokens_for_tokens: {
          description: 'Quote price: exact tokens for tokens',
          params: [
            {
              name: 'asset1',
              type: 'NativeOrAssetId',
            },
            {
              name: 'asset2',
              type: 'NativeOrAssetId',
            },
            {
              name: 'amount',
              type: 'u128',
            },
            {
              name: 'include_fee',
              type: 'bool',
            },
          ],
          type: 'Option<(Balance)>',
        },
        quote_price_tokens_for_exact_tokens: {
          description: 'Quote price: tokens for exact tokens',
          params: [
            {
              name: 'asset1',
              type: 'NativeOrAssetId',
            },
            {
              name: 'asset2',
              type: 'NativeOrAssetId',
            },
            {
              name: 'amount',
              type: 'u128',
            },
            {
              name: 'include_fee',
              type: 'bool',
            },
          ],
          type: 'Option<(Balance)>',
        },
      },
      version: 1,
    },
  ],
};
