# Host Dock network readings

The Network panel starts on **External** and names the included ports.
Choose **NICs** to inspect a single interface or return to External. The
list shows four interfaces per page, with confirmed ports first. Hover for
the full name and rates on narrow panes. Both readings and both paths always
use the same source. Selection only affects this pane. It does not run a
command or change the sampling interval.

## What the numbers mean

- **External** sums RX and TX separately across confirmed device ports in
  the selected host's network namespace. It includes LAN, Internet and
  forwarded traffic at those ports. A packet arriving on port A and
  leaving on B contributes to RX on A and TX on B. The panel does not
  identify unique payload bytes or distinguish Internet traffic.
- **Single interface** uses that interface's own kernel byte counters in
  host direction. A host-side veth can receive what its peer transmits.
  The same traffic can appear on multiple layers. Do not add the rows.
- **Example**. For a bond carrying a VLAN under a bridge, the external
  sum uses the device members once each. The bond, VLAN, bridge, taps,
  tunnels and veth pairs remain inspectable without adding their copies
  to the total. Local container traffic can leave the ports idle.
- **Unavailable** is shown as a dash. Zero means two valid observations
  with no byte increase. If no port qualifies, choose an individual
  interface, including in containers where only a veth is visible.

## Collection and limits

The existing fixed AWK request reads RX and TX from /proc/net/dev and
checks /sys/class/net/<name>/ locally on the selected remote. A port
requires a positive ifindex, an equal iflink and a readable device/uevent.
Only the index and a membership flag accompany the original name and
counters. No device contents, addresses, routes or peer names are sent.
The probe excludes lo and type 772. It accepts names of 1–15 ASCII
letters, digits or characters in `_.@+-`, excluding `.` and `..`.
No shell, new process per interface, elevated privilege or writes are used.

This is an observable device boundary. Guest NICs such as virtio can
qualify. A masked sysfs, unusual driver or switch offload can leave
the sum incomplete. Advanced setups such as SR-IOV may expose overlapping
hardware statistics. Check the listed members. Unknown ports remain
outside the sum. Without ifindex the individual series follows the name
alone, so same-name replacement with increasing counters can go undetected.
Procfs and sysfs reads are not atomic during hotplug.

Rates use differences of unsigned 64-bit byte counters divided by elapsed
collector time in seconds. The graph keeps up to 60 samples per current
interface and aggregate. New identities (name plus ifindex) warm up from
scratch. Missing interfaces drop out. Failed sampling, reboot, clock
rollback, gaps of 20 seconds or more and decreasing counters interrupt
rates. A changed port set or invalid member interrupts the aggregate for
that interval. Unrelated interface resets leave valid series running.
An absent selection falls back to External. Disconnect and host changes
clear pane history and selection.

## Offline checks

Run `node --test` with Node.js 22.15+ from the source root. The topology
matrix in `tests/collector.test.mjs` uses the recording remote and synthetic
counters. `tests/network-awk.test.mjs` redirects the fixed AWK program to
temporary fake procfs and sysfs trees and skips when awk is absent.
View tests inspect recorded GPUI elements, click handlers and path points.
They do not exercise native layout or a real remote.
