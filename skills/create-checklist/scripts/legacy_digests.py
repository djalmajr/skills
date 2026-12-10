"""SHA-256 fingerprints of the earlier checklist-hooks package."""

# For each source path below and commit (8dd1a80, f748a6d, 6bab9c2):
#   git -C "$legacy_clone" show "$commit:$source_path" | shasum -a 256
# Include existing blobs only. The old bin/soho-hooks is now soho-hooks.
# Feedback fingerprints document the package inventory. The checklist
# installer never consults them for feedback ownership.
LEGACY_DIGESTS = {
    "agy/checklist-table-guard.py": (
        "5ace6c9689eca65f0933878ff209b6c5d3ba48f26b3bbf9bf51f93bf5fb789c9",
        "981c7cdc777cfacd2cca533b9195a8540c3178611c637252cca8b5090825a50c",
    ),
    "agy/soho-feedback-nudge.py": (
        "05e1c02337be1cb727f979269cdea08afa307c659d32c399c52adbb4bb8c9635",
    ),
    "soho-hooks": (
        "b4eee4575aae2a7af5f1d5268654dafadeb69f7679044b413ebf1dd5677a65a7",
    ),
    "codex/checklist-guard-start.py": (
        "4c8e51dc1c215ef31c68c730144c31d83f77c64eb30021816d59c37378bf36df",
        "9aa1867744e9e79ecff4fe2766ce675ef80694676c758a1eae9749880212c490",
    ),
    "codex/checklist-guard-stop.py": (
        "71447f82f65103f90a9e103912ac2e9b6a78c5013909b01e9422fc1c3967813b",
        "bf39408df550b32a0c29f7f6560983da0813d7d3c9cdbf7f3d0ddaca457ddd02",
    ),
    "codex/soho-feedback-nudge.py": (
        "00b23141c633c2757bc1c4056d1cff342a62d87abe295481ede115f626750748",
    ),
    "grok/checklist-guard-start.py": (
        "ce1fb805129ed08695d9f00ee939b668fae067c5717b91ce4c99a22cacda4d6d",
        "f26d1a96ded22488ffa83a4867c391610ce7934a733359bfb79231f287e87ba6",
    ),
    "grok/checklist-guard-stop.py": (
        "0bc839420baeb44fb016265af4b5d7f1777fd919ae13394c8fe27fa47ce50ae4",
        "75de94606f8027591c3bc7cf0b7828faac0801b0a4096f282e058beaf1bf8e33",
    ),
    "opencode/checklist-guard.ts": (
        "40173ceda7447a6d4aba085de2295f60596813ef725df25768b5af47210f7497",
        "4bb3b847f59956c6a1360331602c0ec7c4f8a734ab94b5d016070b7d06124c10",
    ),
    "opencode/soho-feedback.ts": (
        "8b52d190c3fa4ae428c460b7a79a1d815dc017c4d10e35dbc4e28ecaa4afe22d",
    ),
    "pi/checklist-table.ts": (
        "4348a41b020651c354e8be396062089ccd4e7ed5cedf69efb9f861a8d0c2f065",
        "af26a14cf9ba43c73c4ee9f94b035238bff9e6b49b5de524078cf79dfd609d4b",
    ),
    "pi/soho-feedback.ts": (
        "bd9973f7ba0ee69ba4a1bcdc66254a6e37fa2c3dbd5e18009563b95049230b06",
    ),
}
