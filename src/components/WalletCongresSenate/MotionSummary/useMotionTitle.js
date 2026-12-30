import { useEffect, useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { blockchainActions } from '../../../redux/actions';
import { blockchainSelectors } from '../../../redux/selectors';
import { decodeCall } from '../../../api/nodeRpcCall';
import { motionTitle, referendumLookup } from '../../../utils/motions';

/**
 * The title of a motion, including motions that start a referendum.
 *
 * Such a motion holds only the hash of the text the citizens will vote on. The
 * text is stored separately on the chain as a "preimage" and has to be fetched.
 * Until it arrives, the title shows the shortened hash.
 *
 * @param motion result of `readMotion`
 */
export default function useMotionTitle(motion) {
  const dispatch = useDispatch();
  const [innerCall, setInnerCall] = useState(null);
  const preimages = useSelector(blockchainSelectors.preimages);

  const lookup = useMemo(() => referendumLookup(motion?.call), [motion?.call]);
  const key = lookup?.hash?.toString();
  const preimage = key ? preimages[key] : undefined;

  useEffect(() => {
    // Only `undefined` means that no answer has arrived. When the chain has no such
    // text, it answers with an empty value, and asking again would not help.
    if (lookup && preimage === undefined) {
      dispatch(blockchainActions.fetchPreimage.call({ hash: lookup.hash, len: lookup.len }));
    }
  }, [dispatch, lookup, preimage]);

  // Decoding takes a moment. If the motion changes meanwhile, the old result is ignored.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (preimage?.isSome) {
        const decoded = await decodeCall(preimage.unwrap());
        if (!cancelled) setInnerCall(decoded);
      } else {
        // No text for this motion: forget the one from the motion shown before.
        setInnerCall(null);
      }
    })();
    return () => { cancelled = true; };
  }, [preimage, key]);

  if (!lookup || !innerCall) return motion.title;
  return motionTitle(innerCall);
}
