package xraybridge

import (
	"errors"
	"os"
	"strconv"
	"strings"
	"sync"

	"github.com/xtls/xray-core/core"
)

const maxConfigBytes = 1 << 20

var (
	mu      sync.Mutex
	runtime core.Server
)

func Start(configJSON string, tunFD int) error {
	mu.Lock()
	defer mu.Unlock()

	if runtime != nil {
		return errors.New("Xray runtime is already running")
	}
	if len(configJSON) == 0 || len(configJSON) > maxConfigBytes || tunFD < 0 {
		return errors.New("invalid Xray startup parameters")
	}

	previousFD, hadPreviousFD := os.LookupEnv("xray.tun.fd")
	if err := os.Setenv("xray.tun.fd", strconv.Itoa(tunFD)); err != nil {
		return errors.New("could not configure Android TUN descriptor")
	}

	config, err := core.LoadConfig("json", strings.NewReader(configJSON))
	restoreErr := restoreTunFD(previousFD, hadPreviousFD)
	if err != nil || restoreErr != nil {
		return errors.New("could not load Xray configuration")
	}

	instance, err := core.New(config)
	if err != nil {
		return errors.New("could not initialize Xray runtime")
	}
	if err := instance.Start(); err != nil {
		_ = instance.Close()
		return errors.New("could not start Xray runtime")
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
		return errors.New("could not stop Xray runtime")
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

func restoreTunFD(previous string, existed bool) error {
	if existed {
		return os.Setenv("xray.tun.fd", previous)
	}
	return os.Unsetenv("xray.tun.fd")
}
