package mihomo

import (
	"net"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestParseDefaultRouteInterfaceUsesLowestActiveMetric(t *testing.T) {
	t.Parallel()
	routes := `Iface Destination Gateway Flags RefCnt Use Metric Mask MTU Window IRTT
tun0 00000000 00000000 0000 0 0 1 00000000 0 0 0
eth1 00000000 0100000A 0003 0 0 200 00000000 0 0 0
eth0 00000000 0100000A 0003 0 0 100 00000000 0 0 0
eth2 0000000A 00000000 0001 0 0 1 00FFFFFF 0 0 0
`
	name, err := parseDefaultRouteInterface(strings.NewReader(routes))
	if err != nil {
		t.Fatalf("parseDefaultRouteInterface() error = %v", err)
	}
	if name != "eth0" {
		t.Fatalf("interface = %q, want eth0", name)
	}
}

func TestParseDefaultRouteInterfaceRejectsMissingDefault(t *testing.T) {
	t.Parallel()
	_, err := parseDefaultRouteInterface(strings.NewReader("Iface Destination Gateway Flags RefCnt Use Metric Mask\neth0 0000000A 0 1 0 0 0 00FFFFFF\n"))
	if err == nil {
		t.Fatal("parseDefaultRouteInterface() error = nil, want rejection")
	}
}

func TestResolveEgressInterfaceAllowsExplicitDisable(t *testing.T) {
	t.Parallel()
	for _, value := range []string{"off", "none", "disabled"} {
		name, err := ResolveEgressInterface(value)
		if err != nil || name != "" {
			t.Errorf("ResolveEgressInterface(%q) = %q, %v; want empty, nil", value, name, err)
		}
	}
}

func TestTunDevicePresentNeedsAnUpTunDevice(t *testing.T) {
	t.Parallel()
	root := t.TempDir()
	for _, name := range []string{"wlo1", "Mihomo", "tun-down"} {
		if err := os.MkdirAll(filepath.Join(root, name), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	for _, name := range []string{"Mihomo", "tun-down"} {
		if err := os.WriteFile(filepath.Join(root, name, "tun_flags"), []byte("0x1002\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	up := net.FlagUp | net.FlagRunning
	wireless := net.Interface{Name: "wlo1", Flags: up}
	cases := []struct {
		name    string
		devices []net.Interface
		want    bool
	}{
		{"physical only", []net.Interface{wireless}, false},
		{"up tun", []net.Interface{wireless, {Name: "Mihomo", Flags: up}}, true},
		{"down tun", []net.Interface{wireless, {Name: "tun-down"}}, false},
		{"no interfaces", nil, false},
	}
	for _, testCase := range cases {
		if got := tunDevicePresent(root, testCase.devices); got != testCase.want {
			t.Errorf("%s: tunDevicePresent() = %v, want %v", testCase.name, got, testCase.want)
		}
	}
}
