// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/**
 * @title NicknameRegistry
 * @dev ERC-4337 optimized nickname registry with atomic operations
 */
contract NicknameRegistry {
    // ============ CONSTANTS ============
    uint256 public constant RESERVATION_DURATION = 1 hours;
    uint256 public constant MAX_NICKNAME_LENGTH = 32;
    uint256 public constant MIN_NICKNAME_LENGTH = 3;

    // ============ STORAGE ============
    // Nickname => owner address
    mapping(string => address) private _nicknameToOwner;

    // Temporary reservations
    struct Reservation {
        address owner;
        uint256 expiresAt;
    }
    mapping(string => Reservation) private _reservations;

    // Authorized factories
    mapping(address => bool) public authorizedFactories;

    // ============ EVENTS ============
    event NicknameRegistered(address indexed owner, string nickname);
    event NicknameReserved(address indexed owner, string nickname, uint256 expiresAt);
    event NicknameReleased(string nickname);
    event FactoryAuthorized(address factory);
    event FactoryRevoked(address factory);

    // ============ ERRORS ============
    error InvalidNickname();
    error NicknameTaken();
    error NotAuthorized();
    error ReservationExpired();
    error ReservationActive();

    // ============ CONSTRUCTOR ============
    constructor() {
        authorizedFactories[msg.sender] = true; // Deployer is initial factory
    }

    /*//////////////////////////////////////////////////////////////
                      ERC-4337 FACTORY FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @dev Atomic nickname registration - called by factory during UserOp validation
     */
    function atomicRegister(
        address owner,
        string calldata nickname
    ) external returns (bool) {
        if (!authorizedFactories[msg.sender]) {
            revert NotAuthorized();
        }

        if (!_isValidNickname(nickname)) {
            revert InvalidNickname();
        }

        // Check if already registered
        if (_nicknameToOwner[nickname] != address(0)) {
            // Check if it's our temporary reservation
            Reservation memory reservation = _reservations[nickname];
            if (reservation.owner == owner && reservation.expiresAt > block.timestamp) {
                // Convert reservation to permanent registration
                delete _reservations[nickname];
                _nicknameToOwner[nickname] = owner;
                emit NicknameRegistered(owner, nickname);
                return true;
            }
            return false;
        }

        // Check if reserved by someone else
        Reservation memory existingReservation = _reservations[nickname];
        if (existingReservation.expiresAt > block.timestamp && existingReservation.owner != owner) {
            return false;
        }

        // Register new nickname
        _nicknameToOwner[nickname] = owner;

        // Clear any reservation
        delete _reservations[nickname];

        emit NicknameRegistered(owner, nickname);
        return true;
    }

    /**
     * @dev Reserve nickname before account deployment
     */
    function reserveNickname(
        address owner,
        string calldata nickname
    ) external returns (bool) {
        if (!authorizedFactories[msg.sender]) {
            revert NotAuthorized();
        }

        if (!_isValidNickname(nickname)) {
            revert InvalidNickname();
        }

        // Check if already registered
        if (_nicknameToOwner[nickname] != address(0)) {
            return false;
        }

        // Check if already reserved (and not expired)
        Reservation memory existing = _reservations[nickname];
        if (existing.expiresAt > block.timestamp) {
            return false;
        }

        // Create reservation
        _reservations[nickname] = Reservation({
            owner: owner,
            expiresAt: block.timestamp + RESERVATION_DURATION
        });

        emit NicknameReserved(owner, nickname, block.timestamp + RESERVATION_DURATION);
        return true;
    }

    /**
     * @dev Check nickname availability
     */
    function isNicknameAvailable(string calldata nickname)
        external
        view
        returns (bool)
    {
        if (_nicknameToOwner[nickname] != address(0)) {
            return false;
        }

        Reservation memory reservation = _reservations[nickname];
        return reservation.expiresAt <= block.timestamp;
    }

    /**
     * @dev Get owner of nickname
     */
    function getNicknameOwner(string calldata nickname)
        external
        view
        returns (address)
    {
        address owner = _nicknameToOwner[nickname];
        if (owner != address(0)) {
            return owner;
        }

        // Check active reservation
        Reservation memory reservation = _reservations[nickname];
        if (reservation.expiresAt > block.timestamp) {
            return reservation.owner;
        }

        return address(0);
    }

    /*//////////////////////////////////////////////////////////////
                      ADMIN FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @dev Authorize a factory contract
     */
    function authorizeFactory(address factory) external {
        require(authorizedFactories[msg.sender], "Not authorized");
        require(factory != address(0), "Invalid factory");
        authorizedFactories[factory] = true;
        emit FactoryAuthorized(factory);
    }

    /**
     * @dev Revoke factory authorization
     */
    function revokeFactory(address factory) external {
        require(authorizedFactories[msg.sender], "Not authorized");
        authorizedFactories[factory] = false;
        emit FactoryRevoked(factory);
    }

    /**
     * @dev Clean up expired reservations
     */
    function cleanExpiredReservations(string[] calldata nicknames) external {
        for (uint256 i = 0; i < nicknames.length; i++) {
            Reservation memory reservation = _reservations[nicknames[i]];
            if (reservation.expiresAt > 0 && reservation.expiresAt <= block.timestamp) {
                delete _reservations[nicknames[i]];
            }
        }
    }

    /*//////////////////////////////////////////////////////////////
                      INTERNAL FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    function _isAvailable(string memory nickname) internal view returns (bool) {
        if (_nicknameToOwner[nickname] != address(0)) {
            return false;
        }

        Reservation memory reservation = _reservations[nickname];
        return reservation.expiresAt <= block.timestamp;
    }

    function _isValidNickname(string memory nickname) internal pure returns (bool) {
        bytes memory b = bytes(nickname);
        uint256 len = b.length;

        if (len < MIN_NICKNAME_LENGTH || len > MAX_NICKNAME_LENGTH) {
            return false;
        }

        for (uint256 i = 0; i < len; ) {
            bytes1 char = b[i];

            if (!(
                (char >= 0x30 && char <= 0x39) || // 0-9
                (char >= 0x41 && char <= 0x5A) || // A-Z
                (char >= 0x61 && char <= 0x7A) || // a-z
                char == 0x5F || // _
                char == 0x2D || // -
                char == 0x2E    // .
            )) {
                return false;
            }
            unchecked { i++; }
        }

        return true;
    }

    /*//////////////////////////////////////////////////////////////
                      VIEW FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @dev Get all data for a nickname
     */
    function getNicknameData(string calldata nickname)
        external
        view
        returns (
            address owner,
            bool isReserved,
            uint256 reservedUntil,
            address reservedBy
        )
    {
        owner = _nicknameToOwner[nickname];

        if (owner == address(0)) {
            Reservation memory reservation = _reservations[nickname];
            if (reservation.expiresAt > block.timestamp) {
                return (
                    address(0),
                    true,
                    reservation.expiresAt,
                    reservation.owner
                );
            }
        }

        return (owner, false, 0, address(0));
    }

    /**
     * @dev Validate nickname format
     */
    function validateNickname(string calldata nickname)
        external
        pure
        returns (bool)
    {
        return _isValidNickname(nickname);
    }
}