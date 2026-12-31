/*
 * Tests the two hooks behind a motion card: the allowed actions and the title.
 * Run: yarn jest src/components/WalletCongresSenate
 *
 * Decoding a call needs the chain, so it is replaced by a call prepared here.
 */
import { renderHook, waitFor } from '@testing-library/react';
import { useDispatch, useSelector } from 'react-redux';
import useMotionActions from '../Motion/useMotionActions';
import useMotionTitle from '../MotionSummary/useMotionTitle';

jest.mock('react-redux', () => ({ useDispatch: jest.fn(), useSelector: jest.fn() }));
jest.mock('../../../api/nodeRpcCall', () => ({
  decodeCall: async () => ({ section: 'council', method: 'setMembers', args: [] }),
}));

const ME = '5Me';
const text = (value) => ({ toString: () => value });
const dispatch = jest.fn();

beforeEach(() => {
  dispatch.mockClear();
  useDispatch.mockReturnValue(dispatch);
});

describe('useMotionActions', () => {
  const actionsFor = (ayes, nays) => {
    useSelector.mockReturnValue(ME);
    return renderHook(() => useMotionActions({
      proposal: '0xabc',
      voting: {
        index: 89, threshold: { toNumber: () => 4 }, ayes: ayes.map(text), nays: nays.map(text),
      },
      voteMotion: (payload) => ({ type: 'VOTE', payload }),
      closeMotion: (payload) => ({ type: 'CLOSE', payload }),
      membersCount: 7,
    })).result.current;
  };

  it('offers both votes to a member who has not voted', () => {
    expect(actionsFor([], [])).toMatchObject({
      canVoteAye: true, canVoteNay: true, isClosable: false, isClosableNaye: false,
    });
  });

  it('offers only the opposite vote after voting', () => {
    expect(actionsFor([ME], [])).toMatchObject({ canVoteAye: false, canVoteNay: true });
    expect(actionsFor([], [ME])).toMatchObject({ canVoteAye: true, canVoteNay: false });
  });

  it('offers closing instead of voting once the threshold is reached', () => {
    expect(actionsFor(['a', 'b', 'c', 'd'], [])).toMatchObject({
      isClosable: true, canVoteAye: false, canVoteNay: false,
    });
  });

  it('offers closing as rejected once the threshold is out of reach', () => {
    expect(actionsFor([], ['a', 'b', 'c']).isClosableNaye).toBe(false);
    expect(actionsFor([], ['a', 'b', 'c', 'd']).isClosableNaye).toBe(true);
  });

  it('sends the proposal and the motion number', () => {
    const actions = actionsFor([], []);

    actions.vote(false);
    actions.closeExecute();

    expect(dispatch.mock.calls).toEqual([
      [{ type: 'VOTE', payload: { proposal: '0xabc', index: 89, vote: false } }],
      [{ type: 'CLOSE', payload: { proposal: '0xabc', index: 89 } }],
    ]);
  });
});

describe('useMotionTitle', () => {
  const REFERENDUM = {
    title: 'Put 0xabc to referendum',
    call: {
      section: 'democracy', method: 'externalPropose', args: [{ asLookup: { hash_: text('0xabc'), len: 9 } }],
    },
  };
  const titleOf = (motion, preimages) => {
    useSelector.mockReturnValue(preimages);
    return renderHook(() => useMotionTitle(motion)).result;
  };

  it('fetches the text of a referendum and shows the hash meanwhile', () => {
    const title = titleOf(REFERENDUM, {});

    expect(title.current).toBe('Put 0xabc to referendum');
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0][0].payload.len).toBe(9);
  });

  it('names the referendum by its text once it arrives', async () => {
    const title = titleOf(REFERENDUM, { '0xabc': { isSome: true, unwrap: () => 'bytes' } });

    await waitFor(() => expect(title.current).toBe('Set the chamber’s members'));
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('does not ask again when the chain has no text', () => {
    // The answer would be the same, and every redraw would send another request.
    const title = titleOf(REFERENDUM, { '0xabc': { isSome: false } });

    expect(title.current).toBe('Put 0xabc to referendum');
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('leaves other motions alone', () => {
    const title = titleOf({ title: 'Send 5 LLM', call: { section: 'llm', method: 'sendLlm', args: [] } }, {});

    expect(title.current).toBe('Send 5 LLM');
    expect(dispatch).not.toHaveBeenCalled();
  });
});
