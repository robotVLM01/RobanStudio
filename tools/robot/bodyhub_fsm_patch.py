#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Check or repair the known classic BodyHub mtxFSM lock leak, without ROS.

Python 2.7 / 3 compatible. The default is read-only:
  python bodyhub_fsm_patch.py /path/to/bodyhub_new_recover/src/BodyHubNode.cpp
  python bodyhub_fsm_patch.py /path/to/bodyhub_new_recover/src/BodyHubNode.cpp --apply

Only four known callback lock layouts are accepted. --apply creates a backup
and replaces the source atomically; it does not build, restart, or contact a
robot. Rebuild the matching ROS package before the repair can take effect.
"""
from __future__ import print_function

import argparse
import hashlib
import os
import re
import shutil
import sys
import tempfile
import time
import uuid


CALLBACKS = (
    b'jointControlCallback', b'MotoPositionCallback',
    b'HeadPositionCallback', b'StateSrvCallback',
)
LOCK_NAME = b'roban_fsm_lock'
LOCK_DECL = (b'std::unique_lock<std::mutex> roban_fsm_lock'
             b'(mtxFSM, std::try_to_lock);')


class UnsupportedSource(ValueError):
    pass


def code_mask(source):
    """Hide C++ comments and strings while preserving byte offsets/newlines."""
    if re.search(br'\bR"', source):
        raise UnsupportedSource('C++ raw strings are not supported by this checker')
    masked = bytearray(source)
    index = 0
    size = len(source)
    while index < size:
        pair = source[index:index + 2]
        char = source[index:index + 1]
        if pair == b'//':
            end = source.find(b'\n', index + 2)
            end = size if end < 0 else end
        elif pair == b'/*':
            close = source.find(b'*/', index + 2)
            if close < 0:
                raise UnsupportedSource('Unterminated C++ comment')
            end = close + 2
        elif char in (b'"', b"'"):
            end = index + 1
            while end < size:
                token = source[end:end + 1]
                if token == b'\\':
                    end += 2
                elif token == char:
                    end += 1
                    break
                else:
                    end += 1
            else:
                raise UnsupportedSource('Unterminated C++ string or character')
        else:
            index += 1
            continue
        for offset in range(index, min(end, size)):
            if source[offset:offset + 1] not in (b'\r', b'\n'):
                masked[offset] = 32
        index = end
    return bytes(masked)


def callback_ranges(mask):
    ranges = []
    for name in CALLBACKS:
        pattern = (br'\b(?:void|bool)\s+' + name +
                   br'\s*\([^{};]*\)\s*\{')
        matches = list(re.finditer(pattern, mask))
        if len(matches) != 1:
            raise UnsupportedSource('%s: expected exactly one definition' % name.decode('ascii'))
        opening = matches[0].end() - 1
        depth = 1
        closing = opening + 1
        while closing < len(mask) and depth:
            token = mask[closing:closing + 1]
            if token == b'{':
                depth += 1
            elif token == b'}':
                depth -= 1
            closing += 1
        if depth:
            raise UnsupportedSource('%s: unbalanced braces' % name.decode('ascii'))
        ranges.append((name, opening + 1, closing - 1))
    return ranges


def repair_callback(name, source, mask, newline):
    """Return bytes and status, accepting only the documented lock shapes."""
    label = name.decode('ascii')
    old_try = br'mtxFSM\s*\.\s*try_lock\s*\(\s*\)'
    old_unlock = br'mtxFSM\s*\.\s*unlock\s*\(\s*\)\s*;'
    new_decl = (br'std\s*::\s*unique_lock\s*<\s*std\s*::\s*mutex\s*>\s+'
                + LOCK_NAME + br'\s*\(\s*mtxFSM\s*,\s*std\s*::\s*try_to_lock\s*\)\s*;')
    own = LOCK_NAME + br'\s*\.\s*owns_lock\s*\(\s*\)'
    fsm_refs = len(re.findall(br'\bmtxFSM\b', mask))
    if LOCK_NAME in mask:
        if fsm_refs != 1 or re.search(old_try + b'|' + old_unlock, mask):
            raise UnsupportedSource('%s: mixed or unknown repaired lock layout' % label)
        guard = (br'if\s*\(\s*' + own + br'\s*\)\s*\{'
                 if name == b'StateSrvCallback' else
                 br'if\s*\(\s*!\s*' + own + br'\s*\)\s*return\s*;')
        if not re.match(br'\A\s*' + new_decl + br'\s*' + guard, mask):
            raise UnsupportedSource('%s: unknown repaired guard' % label)
        expected_refs = 2  # one declaration and one owns_lock guard
        if len(re.findall(br'\b' + LOCK_NAME + br'\b', mask)) != expected_refs:
            raise UnsupportedSource('%s: unexpected RAII lock use' % label)
        return source, 'already repaired'

    if fsm_refs != 2 or len(re.findall(old_try, mask)) != 1 or len(re.findall(old_unlock, mask)) != 1:
        raise UnsupportedSource('%s: unknown mtxFSM operations' % label)
    if name == b'StateSrvCallback':
        opening_pattern = br'\A\s*(?P<guard>if\s*\(\s*' + old_try + br'\s*\)\s*\{)'
        tail = (old_unlock + br'\s*return\s+true\s*;\s*\}\s*'
                br'ROS_WARN\s*\([^;]*\)\s*;\s*return\s+false\s*;\s*\Z')
        guard = b'if (roban_fsm_lock.owns_lock()) {'
    else:
        opening_pattern = br'\A\s*(?P<guard>if\s*\(\s*!\s*' + old_try + br'\s*\)\s*return\s*;)'
        tail = old_unlock + br'\s*\Z'
        guard = b'if (!roban_fsm_lock.owns_lock()) return;'
    opening = re.search(opening_pattern, mask)
    ending = re.search(tail, mask)
    if opening is None or ending is None:
        raise UnsupportedSource('%s: lock is not at the expected entry/exit' % label)
    # Preserve the surrounding body verbatim, including its original encoding.
    unlock = re.search(old_unlock, mask)
    guard_start = opening.start('guard')
    indent = source[source.rfind(b'\n', 0, guard_start) + 1:guard_start]
    prefix = source[:guard_start] + LOCK_DECL + newline + indent + guard
    remove_start, remove_end = unlock.start(), unlock.end()
    line_start = source.rfind(b'\n', 0, remove_start) + 1
    line_end = source.find(b'\n', remove_end)
    line_end = len(source) if line_end < 0 else line_end + 1
    if not source[line_start:remove_start].strip() and not source[remove_end:line_end].strip():
        remove_start, remove_end = line_start, line_end
    result = (prefix + source[opening.end():remove_start] +
              source[remove_end:])
    return result, 'needs repair'


def patch_source(source):
    """Validate every relevant callback before returning any modified bytes."""
    mask = code_mask(source)
    ranges = callback_ranges(mask)
    declaration = list(re.finditer(br'\bstd\s*::\s*mutex\s+mtxFSM\s*;', mask))
    if len(declaration) != 1:
        raise UnsupportedSource('Expected one std::mutex mtxFSM declaration')
    for match in re.finditer(br'\bmtxFSM\b', mask):
        allowed = declaration[0].start() <= match.start() < declaration[0].end()
        allowed = allowed or any(start <= match.start() < end for _, start, end in ranges)
        if not allowed:
            raise UnsupportedSource('mtxFSM is also used outside the four known callbacks')
    newline = b'\r\n' if b'\r\n' in source else b'\n'
    updates = []
    statuses = []
    for name, start, end in ranges:
        replacement, status = repair_callback(name, source[start:end], mask[start:end], newline)
        statuses.append((name.decode('ascii'), status))
        if replacement != source[start:end]:
            updates.append((start, end, replacement))
    result = source
    for start, end, replacement in sorted(updates, reverse=True):
        result = result[:start] + replacement + result[end:]
    if updates and not re.search(br'^\s*#\s*include\s*<\s*mutex\s*>', source, re.MULTILINE):
        bom = b'\xef\xbb\xbf' if result.startswith(b'\xef\xbb\xbf') else b''
        result = bom + b'#include <mutex>' + newline + result[len(bom):]
    return result, statuses


def write_patch(path, original, repaired):
    if os.path.islink(path):
        raise ValueError('Refusing to replace a symbolic link')
    with open(path, 'rb') as stream:
        if stream.read() != original:
            raise ValueError('Source changed during inspection; run again')
    stamp = time.strftime('%Y%m%dT%H%M%SZ', time.gmtime())
    backup = path + '.fsm-backup-' + stamp + '-' + uuid.uuid4().hex[:8]
    shutil.copy2(path, backup)
    descriptor, temporary = tempfile.mkstemp(prefix='.bodyhub-fsm-', dir=os.path.dirname(path))
    try:
        with os.fdopen(descriptor, 'wb') as stream:
            stream.write(repaired)
            stream.flush()
            os.fsync(stream.fileno())
        shutil.copystat(path, temporary)
        os.rename(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
    return backup


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', help='Path to the matching BodyHubNode.cpp')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--apply', action='store_true', help='Back up and repair the checked source')
    mode.add_argument('--check-only', action='store_true', help='Read-only check (the default)')
    args = parser.parse_args(argv)
    path = os.path.abspath(os.path.expanduser(args.source))
    try:
        if os.path.islink(path):
            raise ValueError('Refusing a symbolic-link source')
        with open(path, 'rb') as stream:
            source = stream.read()
        repaired, statuses = patch_source(source)
        for name, status in statuses:
            print('%s: %s' % (name, status))
        print('SHA256: %s' % hashlib.sha256(source).hexdigest())
        if repaired == source:
            print('OK: All four callbacks already use the checked RAII lock layout; no changes.')
        elif not args.apply:
            print('CHECK-ONLY: Known lock-leak layout found; no files changed. Use --apply to back up and repair.')
        else:
            backup = write_patch(path, source, repaired)
            print('BACKUP: %s' % backup)
            print('APPLIED: %s' % path)
            print('Rebuild the matching BodyHub package and restart it safely for this repair to take effect.')
        return 0
    except (IOError, OSError, ValueError) as error:
        print('REFUSED: %s; no repair applied.' % error, file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())
