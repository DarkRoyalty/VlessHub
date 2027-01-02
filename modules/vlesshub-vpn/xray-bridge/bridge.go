package xraybridge

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"sync"
	"syscall"

	"github.com/xtls/xray-core/transport/internet"

	"github.com/xtls/xray-core/core"
)

const maxConfigBytes = 1 << 20

// SocketProtector is implemented by Android and delegates to VpnService.protect.
type SocketProtector interface {
	Protect(fd int) bool
}

var (
	mu                 sync.Mutex
	runtime            core.Server
	protectorMu        sync.RWMutex
	socketProtector    SocketProtector
	dialerControllerOn bool
)

// SetSocketProtector installs the Android VpnService.protect callback used for
// every outbound TCP and UDP socket created by Xray's system dialer.
func SetSocketProtector(protector SocketProtector) error {
	if protector == nil {
		return errors.New("Android socket protector is required")
	}

	protectorMu.Lock()
	socketProtector = protector
	if dialerControllerOn {
		protectorMu.Unlock()
		return nil
	}

	err := internet.RegisterDialerController(func(network, address string, raw syscall.RawConn) error {
		var protectErr error
		controlErr := raw.Control(func(fd uintptr) {
			protectorMu.RLock()
			current := socketProtector
			protectorMu.RUnlock()
			if current == nil || !current.Protect(int(fd)) {
				protectErr = fmt.Errorf("VpnService.protect failed for %s socket to %s", network, address)
			}
		})
		if controlErr != nil {
			return controlErr
		}
		return protectErr
	})
	if err != nil {
		protectorMu.Unlock()
		return fmt.Errorf("register Android socket protection: %w", err)
	}
	dialerControllerOn = true
	protectorMu.Unlock()
	return nil
}

func Start(configJSON string, tunFD int) error {
	mu.Lock()
	defer mu.Unlock()

	if runtime != nil {
		return errors.New("Xray runtime is already running")
	}
	if len(configJSON) == 0 || len(configJSON) > maxConfigBytes || tunFD < 0 {
		return errors.New("invalid Xray startup parameters")
	}

	configJSON, err := ensureTunInbound(configJSON)
	if err != nil {
		return fmt.Errorf("invalid Xray configuration: %w", err)
	}

	// Xray's Android TUN inbound reads the externally-established VpnService
	// descriptor from either documented environment variable. Keep both set
	// until core.New and Server.Start have completed: loading JSON alone does
	// not initialize the inbound.
	previousUpper, hadUpper := os.LookupEnv("XRAY_TUN_FD")
	previousLower, hadLower := os.LookupEnv("xray.tun.fd")
	fdValue := strconv.Itoa(tunFD)
	if err := os.Setenv("XRAY_TUN_FD", fdValue); err != nil {
		return fmt.Errorf("set XRAY_TUN_FD: %w", err)
	}
	if err := os.Setenv("xray.tun.fd", fdValue); err != nil {
		_ = restoreEnv("XRAY_TUN_FD", previousUpper, hadUpper)
		return fmt.Errorf("set xray.tun.fd: %w", err)
	}

	restore := func() error {
		upperErr := restoreEnv("XRAY_TUN_FD", previousUpper, hadUpper)
		lowerErr := restoreEnv("xray.tun.fd", previousLower, hadLower)
		if upperErr != nil {
			return upperErr
		}
		return lowerErr
	}

	config, err := core.LoadConfig("json", strings.NewReader(configJSON))
	if err != nil {
		_ = restore()
		return fmt.Errorf("load Xray configuration: %w", err)
	}

	instance, err := core.New(config)
	if err != nil {
		_ = restore()
		return fmt.Errorf("initialize Xray: %w", err)
	}
	if err := instance.Start(); err != nil {
		_ = instance.Close()
		_ = restore()
		return fmt.Errorf("start Xray: %w", err)
	}

	if err := restore(); err != nil {
		_ = instance.Close()
		return fmt.Errorf("restore TUN environment: %w", err)
	}

	runtime = instance
	return nil
}

func Stop() error {
	mu.Lock()
	defer mu.Unlock()

	if runtime == nil {
		return nil
	}
	instance := runtime
	runtime = nil
	if err := instance.Close(); err != nil {
		return fmt.Errorf("stop Xray: %w", err)
	}
	return nil
}

func IsRunning() bool {
	mu.Lock()
	defer mu.Unlock()
	return runtime != nil
}

func Version() string {
	return core.Version()
}

func ensureTunInbound(configJSON string) (string, error) {
	var config map[string]json.RawMessage
	if err := json.Unmarshal([]byte(configJSON), &config); err != nil {
		return "", err
	}
	if config == nil {
		return "", errors.New("configuration must be a JSON object")
	}

	var inbounds []json.RawMessage
	if raw, ok := config["inbounds"]; ok && len(raw) > 0 && !bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
		if err := json.Unmarshal(raw, &inbounds); err != nil {
			return "", fmt.Errorf("inbounds must be an array: %w", err)
		}
	}
	for _, raw := range inbounds {
		var inbound struct {
			Protocol string `json:"protocol"`
		}
		if err := json.Unmarshal(raw, &inbound); err != nil {
			return "", fmt.Errorf("invalid inbound: %w", err)
		}
		if inbound.Protocol == "tun" {
			return configJSON, nil
		}
	}

	tunInbound := json.RawMessage(`{"tag":"tun-in","port":0,"protocol":"tun","settings":{"mtu":1500}}`)
	inbounds = append(inbounds, tunInbound)
	encodedInbounds, err := json.Marshal(inbounds)
	if err != nil {
		return "", fmt.Errorf("encode TUN inbound: %w", err)
	}
	config["inbounds"] = encodedInbounds

	encodedConfig, err := json.Marshal(config)
	if err != nil {
		return "", fmt.Errorf("encode Xray configuration: %w", err)
	}
	return string(encodedConfig), nil
}

func restoreEnv(key, previous string, existed bool) error {
	if existed {
		return os.Setenv(key, previous)
	}
	return os.Unsetenv(key)
}
