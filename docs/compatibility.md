# Compatibility between versions

What a version of Tasklace promises to the files and to the people of other versions.

## Files

Every file written by any version of Tasklace, from the preview 0.1 on, opens in every later version. An older version
never opens a file written by a newer one that holds more than it knows: it says that the plan comes from a newer
version of Tasklace and asks to update Tasklace. The [file format](file-format.md) tells how.

## Sharing a plan

**From version 1.0 on, every 1.x version of Tasklace shares a plan with every other 1.x version**, on a local network as
through a relay:

- The formats that computers sharing a plan exchange stay the same for all of 1.x: the announcement of a plan on a local
  network, the opening of a connection there, its encrypted channel and the codes it closes with, the messages of a
  plan, the links of a relay, the frames between a member and a relay, and the records a relay keeps. So do the limits
  each computer sets on what it accepts from another. Changing any of them makes a version 2.0.
- What a plan holds may grow within 1.x, as it can in a file. A person whose Tasklace is older than the plan is told that
  the plan comes from a newer version of Tasklace and leaves the shared plan, keeping the plan open on their computer,
  until they update Tasklace. On a local network, when the host is the one whose Tasklace is older, the host stays and
  is told that a person uses a newer version: the changes of that person are refused and kept in their own copy of the
  plan until one of them updates Tasklace. No change is lost or merged wrongly.
- A relay of any 1.x version serves Tasklace of any 1.x version, and a relay updated within 1.x keeps the plans it held.

Version 0.5 already exchanges the same formats as version 1.0, so it can share a plan with it, but the promise starts at
1.0. On a local network, the previews 0.1 to 0.4 are told that the other side uses another version of Tasklace;
through a relay, what they can do is told in the [file format](file-format.md#versions-and-compatibility).

## How it is checked

The tests keep every exchange written by version 0.5.0, with fixed randomness, and check that the current code writes
the same bytes from the same randomness and reads every one of them back as it was written: the announcement of a plan
on a local network, the opening of a connection there by its code and by the key of the plan, in both roles, the
messages sealed in its channel, the messages of a plan, the links and frames of a relay with every reason a relay
refuses for, the changes, snapshots and presence sealed for it, a message too large for one frame, and the file of a
room. Messages compressed as Tasklace really compresses them are kept too, and read back. Further tests fail as soon as
the version of one of these formats, a code a connection closes with, or a limit on what a computer accepts changes.
