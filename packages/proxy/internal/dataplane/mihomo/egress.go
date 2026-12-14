package mihomo

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

const (
	linuxRouteTablePath = "/proc/net/route"
	linuxSysClassNet    = "/sys/class/net"
)

// ResolveEgressInterface returns the physical interface that the managed
// Mihomo process should bind for outbound traffic. Reading /proc/net/route
// intentionally uses the main routing table, which is not replaced by Clash
// style policy routing through a TUN device. auto binds nothing when the host
// has no TUN device, since then nothing can capture the dials.
// See .agents/notes/implemented/bug-fix/2026-12-14-egress-binding-bypasses-host-tun.md
func ResolveEgressInterface(value string) (string, error) {
	value = strings.TrimSpace(value)
	switch strings.ToLower(value) {
	case "off", "none", "disabled":
		return "", nil
	case "auto":
		devices, err := net.Interfaces()
		if err != nil {
			return "", fmt.Errorf("list host interfaces: %w", err)
		}
		if !tunDevicePresent(linuxSysClassNet, devices) {
			return "", nil
		}
		file, err := os.Open(linuxRouteTablePath)
		if err != nil {
			return "", fmt.Errorf("open Linux main route table: %w", err)
		}
		defer file.Close()
		value, err = parseDefaultRouteInterface(file)
		if err != nil {
			return "", err
		}
	case "":
		return "", errors.New("egress interface is required")
	}

	device, err := net.InterfaceByName(value)
	if err != nil {
		return "", fmt.Errorf("resolve egress interface %q: %w", value, err)
	}
	if device.Flags&net.FlagUp == 0 {
		return "", fmt.Errorf("egress interface %q is down", value)
	}
	if device.Flags&net.FlagLoopback != 0 {
		return "", fmt.Errorf("egress interface %q is loopback", value)
	}
	return device.Name, nil
}

// tunDevicePresent reports whether any up interface is a TUN device; the
// kernel exposes tun_flags under sysfs only for TUN and TAP devices.
func tunDevicePresent(sysClassNet string, devices []net.Interface) bool {
	for _, device := range devices {
		if device.Flags&net.FlagUp == 0 {
			continue
		}
		if _, err := os.Stat(filepath.Join(sysClassNet, device.Name, "tun_flags")); err == nil {
			return true
		}
	}
	return false
}

func parseDefaultRouteInterface(reader io.Reader) (string, error) {
	scanner := bufio.NewScanner(io.LimitReader(reader, 1<<20))
	bestInterface := ""
	bestMetric := int(^uint(0) >> 1)
	for scanner.Scan() {
		fields := strings.Fields(scanner.Text())
		if len(fields) < 8 || fields[1] != "00000000" || fields[7] != "00000000" {
			continue
		}
		flags, err := strconv.ParseUint(fields[3], 16, 32)
		if err != nil || flags&1 == 0 {
			continue
		}
		metric, err := strconv.Atoi(fields[6])
		if err != nil || metric < 0 {
			continue
		}
		if bestInterface == "" || metric < bestMetric || metric == bestMetric && fields[0] < bestInterface {
			bestInterface = fields[0]
			bestMetric = metric
		}
	}
	if err := scanner.Err(); err != nil {
		return "", fmt.Errorf("read Linux main route table: %w", err)
	}
	if bestInterface == "" {
		return "", errors.New("Linux main route table has no active default route")
	}
	return bestInterface, nil
}
