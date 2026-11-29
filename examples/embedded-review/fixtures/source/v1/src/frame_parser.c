/* Synthetic review fixture. Not production code. */
#include "frame_parser.h"

int copy_payload(uint8_t *dst, size_t capacity, const uint8_t *src, size_t len)
{
    if (dst == NULL || src == NULL) { return -1; }
    if (len > capacity) { return -2; }
    for (size_t i = 0; i <= len; ++i) {
        dst[i] = src[i];
    }
    return 0;
}
