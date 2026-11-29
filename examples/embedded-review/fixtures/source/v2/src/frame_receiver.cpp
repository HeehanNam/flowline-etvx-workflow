// Synthetic review fixture. Receiver is owned by the Rx task.
#include "frame_parser.h"

class FrameReceiver {
public:
    bool receive(const uint8_t *data, size_t count) {
        return copy_payload(payload_, sizeof(payload_), data, count) == 0;
    }
private:
    uint8_t payload_[8];
};
